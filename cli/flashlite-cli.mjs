#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import * as lib from './lib.mjs';

const HELP = `FlashLite CLI ${'1.1.0'}

用法:
  flashlite-cli doctor
      显示 Node、数据目录与导入目录。

  flashlite-cli scan <目录> [--collection <名称>] [--copy] [--out <清单.json>]
      递归扫描 .swf，计算 SHA256，生成合集清单。
      --copy  同时把文件复制到 _imports（GUI 导入清单后可直接播放）。

  flashlite-cli import <文件...> [--collection <名称>] [--out <清单.json>]
      复制 SWF 到 _imports，并生成合集清单。

  flashlite-cli download <sha256> [--collection <名称>] [--out <清单.json>]
      从公共存档站按哈希下载，校验后写入 _imports，并生成清单。

  flashlite-cli merge <清单...> [--out <合并.json>]
      合并多份清单，同名合集合并、按 sha256/文件去重。

全局选项:
  --data-dir <目录>   覆盖数据目录（默认 %APPDATA%\\com.flashlite.desktop）
  --out <文件>        把清单写入文件，stdout 只输出摘要
  --help              显示本帮助

输出为 JSON。成功退出码 0，失败为 1 并输出 {"ok":false,"error":"..."}。
`;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { flags.help = true; continue; }
    if (arg === '--copy') { flags.copy = true; continue; }
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`参数 --${key} 缺少值`);
      }
      flags[key] = value;
      i++;
      continue;
    }
    positional.push(arg);
  }
  return { positional, flags };
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const command = positional[0] || 'help';

  if (flags.help || command === 'help') {
    console.log(HELP);
    return;
  }

  const dataDir = flags['data-dir'] ? path.resolve(flags['data-dir']) : lib.defaultDataDir();
  const outFile = flags.out ? path.resolve(flags.out) : null;
  const collection = flags.collection || '我的收藏';

  async function emit(manifest) {
    const total = manifest.collections.reduce((n, c) => n + c.games.length, 0);
    if (outFile) {
      await lib.writeManifest(manifest, outFile);
      console.log(JSON.stringify({ ok: true, out: outFile, collections: manifest.collections.length, games: total }));
    } else {
      console.log(JSON.stringify(manifest, null, 2));
    }
  }

  if (command === 'doctor') {
    const imports = lib.importsDir(dataDir);
    console.log(JSON.stringify({
      ok: true,
      node: process.version,
      platform: process.platform,
      dataDir,
      importsDir: imports,
      dataDirExists: fs.existsSync(dataDir),
      importsDirExists: fs.existsSync(imports),
    }, null, 2));
    return;
  }

  if (command === 'scan') {
    const dir = positional[1];
    if (!dir) throw new Error('用法: scan <目录>');
    const files = await lib.scanDir(dir);
    const games = [];
    for (const file of files) {
      games.push(await lib.makeGame(file, { dataDir, copy: Boolean(flags.copy) }));
    }
    await emit(lib.makeManifest(collection, games));
    return;
  }

  if (command === 'import') {
    const files = positional.slice(1);
    if (!files.length) throw new Error('用法: import <文件...>');
    const games = [];
    for (const file of files) {
      if (!fs.existsSync(file)) throw new Error('文件不存在: ' + file);
      games.push(await lib.makeGame(file, { dataDir, copy: true }));
    }
    await emit(lib.makeManifest(collection, games));
    return;
  }

  if (command === 'download') {
    const sha = positional[1];
    if (!sha) throw new Error('用法: download <sha256>');
    const game = await lib.downloadSwf(sha, { dataDir });
    await emit(lib.makeManifest(collection, [game]));
    return;
  }

  if (command === 'merge') {
    const files = positional.slice(1);
    if (!files.length) throw new Error('用法: merge <清单...>');
    const manifests = files.map((file) => lib.readManifest(file));
    await emit(lib.mergeManifests(manifests));
    return;
  }

  throw new Error('未知命令: ' + command);
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err.message }));
  process.exit(1);
});