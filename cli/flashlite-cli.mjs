#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import * as lib from './lib.mjs';

const VERSION = '2.2.0';

const HELP = `FlashLite CLI ${VERSION}

用法:
  flashlite-cli doctor
      显示 Node、数据目录、资料库与配置位置。

  flashlite-cli collections [--detail]
      列出应用里的合集与条目数（读 data/collections.json）。

  flashlite-cli add <文件或目录...> --collection <合集> [--name <显示名>]
      把 SWF 复制进 _imports 并直接追加到指定合集（合集不存在则创建）。
      目录会递归扫描。按 sha256 去重，已存在则跳过。

  flashlite-cli download <sha256> --collection <合集> [--name <显示名>]
      按哈希从存档站下载，校验 SHA256 后追加到合集。

  flashlite-cli from-url <链接> --collection <合集> [--name <显示名>]
      从存档站链接下载：自动识别来源（Flash保存计划 / oldswf / Internet Archive），
      解析标题并下载 SWF，自动取名。
      这是“用户丢一个链接，agent 直接入库”的入口。

  flashlite-cli search <关键词> [--limit 10]
      检索 Flash保存计划，返回 id / 标题 / 链接。

  flashlite-cli search-oldswf <关键词> [--limit 10]
      检索 oldswf.com，返回编号 / 中文标题 / 链接。

  flashlite-cli search-archive <关键词> [--limit 10]
      检索 Internet Archive，返回 identifier / 标题 / 链接。

  flashlite-cli sources
      列出各资源站的支持情况：能否直接下载、标题从哪来、有没有封面。
      下载时若站点有封面，会顺手存一张到 _thumbs（已有则跳过）。

  flashlite-cli rename <sha256或文件名> --name <新名称> [--collection <合集>]
      修改条目显示名。

  flashlite-cli config get
  flashlite-cli config set ui.columns=3 ui.theme=dark home.title=我的收藏
  flashlite-cli config preset <bloom|night|album>
  flashlite-cli config reset
      读写 data/app-config.json（外观与布局，agent 改这里，不改代码）。

  flashlite-cli export <合集> --out <目录>
      导出合集：复制 SWF 到 _imports 并生成 manifest.json。

  flashlite-cli scan <目录> [--collection <名称>] [--copy] [--out <清单.json>]
  flashlite-cli import <文件...> [--collection <名称>] [--out <清单.json>]
  flashlite-cli merge <清单...> [--out <合并.json>]
      旧版“生成清单”流程，保留兼容；新流程请用 add。

全局选项:
  --data-dir <目录>   覆盖数据目录（默认 %LOCALAPPDATA%\\FlashLite\\data）
  --json              （默认开启）结构化输出
  --help              显示本帮助

输出一律为 JSON；成功退出码 0，失败为 1 且输出 {"ok":false,"error":"..."}。
`;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { flags.help = true; continue; }
    if (arg === '--copy' || arg === '--json' || arg === '--detail') { flags[arg.slice(2)] = true; continue; }
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`参数 --${key} 缺少值`);
      flags[key] = value;
      i++;
      continue;
    }
    positional.push(arg);
  }
  return { positional, flags };
}

const out = (value) => console.log(JSON.stringify(value, null, 2));
const ok = (extra) => ({ ok: true, ...extra });

async function collectFiles(inputs) {
  const files = [];
  for (const input of inputs) {
    const abs = path.resolve(input);
    if (!fs.existsSync(abs)) throw new Error('不存在: ' + input);
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      files.push(...await lib.scanDir(abs));
    } else if (lib.isSwf(abs)) {
      files.push(abs);
    } else {
      throw new Error('不是 .swf 文件: ' + input);
    }
  }
  return files;
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const command = positional[0] || 'help';

  if (flags.help || command === 'help') { console.log(HELP); return; }

  const dataDir = flags['data-dir'] ? path.resolve(flags['data-dir']) : lib.defaultDataDir();
  const outFile = flags.out ? path.resolve(flags.out) : null;
  const collection = flags.collection || '我的收藏';

  async function emit(manifest) {
    const total = manifest.collections.reduce((n, c) => n + c.games.length, 0);
    if (outFile) {
      await lib.writeManifest(manifest, outFile);
      out(ok({ out: outFile, collections: manifest.collections.length, games: total }));
    } else {
      out(manifest);
    }
  }

  if (command === 'doctor') {
    const library = await lib.readLibrary(dataDir);
    const config = await lib.readConfig(dataDir);
    out({
      ok: true,
      version: VERSION,
      node: process.version,
      platform: process.platform,
      dataDir,
      importsDir: lib.importsDir(dataDir),
      libraryFile: lib.libraryPath(dataDir),
      configFile: lib.configPath(dataDir),
      dataDirExists: fs.existsSync(dataDir),
      libraryExists: fs.existsSync(lib.libraryPath(dataDir)),
      collections: (library.collections || []).length,
      games: lib.librarySummary(library).totalGames,
      ui: config.ui,
    });
    return;
  }

  if (command === 'collections') {
    const library = await lib.readLibrary(dataDir);
    const summary = lib.librarySummary(library);
    if (flags.detail) summary.games_list = library.collections;
    out(summary);
    return;
  }

  if (command === 'add') {
    const inputs = positional.slice(1);
    if (!inputs.length) throw new Error('用法: add <文件或目录...> --collection <合集>');
    const files = await collectFiles(inputs);
    if (!files.length) throw new Error('没有找到可导入的 .swf');
    const library = await lib.readLibrary(dataDir);
    const results = [];
    for (const file of files) {
      const game = await lib.makeGame(file, { dataDir, copy: true, source: '本地收藏' });
      if (flags.name && files.length === 1) game.name = flags.name;
      const { added } = lib.addGameToCollection(library, collection, game);
      results.push({ name: game.name, file: game.file, added });
    }
    await lib.writeLibrary(library, dataDir);
    const col = lib.findCollection(library, collection);
    out(ok({
      collection: col.name,
      collectionId: col.id,
      added: results.filter((r) => r.added).length,
      skipped: results.filter((r) => !r.added).length,
      total: col.games.length,
      items: results.map((r) => ({ ...r, nameHint: lib.nameNeedsReview(r.name) ? '名称可能是哈希或拼音，建议用 rename 补上真名' : null })),
      library: lib.libraryPath(dataDir),
    }));
    return;
  }

  if (command === 'download' || command === 'from-url') {
    const target = positional[1];
    if (!target) throw new Error(`用法: ${command} <${command === 'download' ? 'sha256' : '链接或编号'}> --collection <合集>`);
    let name = flags.name || '';
    let game;

    if (command === 'from-url') {
      // 自动识别来源
      if (/oldswf\.com\/game\/\d+/.test(target) || /^\d+$/.test(target)) {
        const item = await lib.resolveOldswfItem(target);
        name = name || item.title;
        game = await lib.downloadFromOldswf(item.id, { dataDir, name });
      } else if (/archive\.org\/details\//.test(target)) {
        const m = /\/details\/([a-zA-Z0-9_-]+)/.exec(target);
        const identifier = m ? m[1] : target;
        const item = await lib.resolveArchiveDotOrg(identifier);
        name = name || item.title;
        game = await lib.downloadFromArchiveDotOrg(identifier, { dataDir, name });
      } else {
        const item = await lib.resolveArchiveItem(target);
        name = name || item.title;
        game = await lib.downloadSwf(item.sha256, { dataDir, name });
      }
    } else {
      game = await lib.downloadSwf(target, { dataDir, name });
    }
    const library = await lib.readLibrary(dataDir);
    const { added } = lib.addGameToCollection(library, collection, game);
    await lib.writeLibrary(library, dataDir);
    const col = lib.findCollection(library, collection);
    const nameHint = lib.nameNeedsReview(game.name) ? '名称可能是哈希或拼音，建议用 rename 补上真名' : null;
    out(ok({ collection: col.name, game, added, total: col.games.length, nameHint }));
    return;
  }

  if (command === 'search') {
    const keyword = positional.slice(1).join(' ').trim();
    if (!keyword) throw new Error('用法: search <关键词> [--limit 10]');
    const limit = flags.limit ? Number(flags.limit) : 10;
    out(await lib.searchArchive(keyword, { limit }));
    return;
  }

  if (command === 'search-oldswf') {
    const keyword = positional.slice(1).join(' ').trim();
    if (!keyword) throw new Error('用法: search-oldswf <关键词> [--limit 10]');
    const limit = flags.limit ? Number(flags.limit) : 10;
    out(await lib.searchOldswf(keyword, { limit }));
    return;
  }

  if (command === 'sources') {
    out(ok({ dataDir, coverDir: lib.thumbsDir(dataDir), sources: lib.RESOURCE_STATIONS }));
    return;
  }

  if (command === 'search-archive') {
    const keyword = positional.slice(1).join(' ').trim();
    if (!keyword) throw new Error('用法: search-archive <关键词> [--limit 10]');
    const limit = flags.limit ? Number(flags.limit) : 10;
    out(await lib.searchArchiveDotOrg(keyword, { limit }));
    return;
  }

  if (command === 'rename') {
    const selector = positional[1];
    const name = flags.name;
    if (!selector || !name) throw new Error('用法: rename <sha256或文件名> --name <新名称>');
    const library = await lib.readLibrary(dataDir);
    const isSha = /^[a-f0-9]{64}$/i.test(selector);
    const hit = lib.renameInLibrary(library, {
      sha256: isSha ? selector.toLowerCase() : '',
      localFile: isSha ? '' : selector,
      collection: flags.collection || null,
    }, name);
    if (!hit) throw new Error('没有找到条目: ' + selector);
    await lib.writeLibrary(library, dataDir);
    out(ok({ renamed: hit.name, file: hit.localFile }));
    return;
  }

  if (command === 'config') {
    const sub = positional[1] || 'get';
    const config = await lib.readConfig(dataDir);
    if (sub === 'get') { out(ok({ file: lib.configPath(dataDir), config })); return; }
    if (sub === 'path') { out(ok({ file: lib.configPath(dataDir) })); return; }
    if (sub === 'reset') {
      const res = await lib.writeConfig(lib.defaultConfig(), dataDir);
      out(ok({ file: res.file, config: res.config, reset: true }));
      return;
    }
    if (sub === 'preset') {
      const preset = positional[2];
      if (!preset) throw new Error('用法: config preset <bloom|night|album>');
      const res = await lib.writeConfig(lib.applyThemePreset(config, preset), dataDir);
      out(ok({ file: res.file, preset, config: res.config, warnings: res.warnings }));
      return;
    }
    if (sub === 'set') {
      const assignments = positional.slice(2);
      if (!assignments.length) throw new Error('用法: config set ui.columns=3 ui.theme=dark');
      const res = await lib.writeConfig(lib.applyConfigPatch(config, assignments), dataDir);
      out(ok({ file: res.file, config: res.config, warnings: res.warnings }));
      return;
    }
    throw new Error('未知 config 子命令: ' + sub);
  }

  if (command === 'export') {
    const name = positional[1];
    if (!name || !flags.out) throw new Error('用法: export <合集> --out <目录>');
    const library = await lib.readLibrary(dataDir);
    out(await lib.exportCollection(library, name, flags.out, { dataDir }));
    return;
  }

  if (command === 'scan') {
    const dir = positional[1];
    if (!dir) throw new Error('用法: scan <目录>');
    const files = await lib.scanDir(dir);
    const games = [];
    for (const file of files) games.push(await lib.makeGame(file, { dataDir, copy: Boolean(flags.copy) }));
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

  if (command === 'merge') {
    const files = positional.slice(1);
    if (!files.length) throw new Error('用法: merge <清单...>');
    await emit(lib.mergeManifests(files.map((file) => lib.readManifest(file))));
    return;
  }

  throw new Error('未知命令: ' + command);
}

main().catch((err) => {
  const msg = String(err.message || err)
  const rules = [
    [/^用法[:：]/, 'BAD_ARGS', 'Usage error. Run with --help for usage.'],
    [/^未知命令|^未知 config/, 'UNKNOWN_COMMAND', 'Unknown command. Run with --help.'],
    [/不存在/, 'NOT_FOUND', 'File or entry not found.'],
    [/invalid sha256/, 'INVALID_SHA256', 'Invalid SHA256: expected 64 hex characters.'],
    [/^download failed/, 'DOWNLOAD_FAILED', 'Download failed (network or archive unavailable).'],
    [/^没有这个合集/, 'COLLECTION_NOT_FOUND', 'Collection not found.'],
    [/^没有找到条目/, 'ENTRY_NOT_FOUND', 'Entry not found.'],
    [/^不是 \.swf/, 'NOT_SWF', 'Not a .swf file.'],
    [/^读取 .* 失败|不是合法|不是合法的 JSON/, 'BAD_LIBRARY', 'Invalid or unreadable library/config JSON.'],
    [/^配置格式/, 'BAD_CONFIG', 'Config must use group.key=value.'],
  ]
  const hit = rules.find(([re]) => re.test(msg))
  const code = hit ? hit[1] : 'ERROR'
  const errorEn = hit ? hit[2] : 'Unexpected error.'
  console.error(JSON.stringify({ ok: false, code, error: msg, error_en: errorEn }))
  process.exit(1)
});