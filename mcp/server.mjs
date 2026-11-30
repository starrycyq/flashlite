#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import * as lib from '../cli/lib.mjs';

const SERVER_NAME = 'flashlite';
const SERVER_VERSION = '2.2.0';

const TOOLS = [
  {
    name: 'get_paths',
    description: '返回 FlashLite 的数据目录、资料库文件与 _imports 目录，便于确认 CLI/GUI 写入位置。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_collections',
    description: '列出应用里现有的合集与条目数（读 data/collections.json，GUI 与 CLI 共用）。',
    inputSchema: {
      type: 'object',
      properties: {
        data_dir: { type: 'string', description: '覆盖数据目录（测试用）' },
        detail: { type: 'boolean', description: '为 true 时返回每个合集的完整条目' },
      },
    },
  },
  {
    name: 'add_swf_to_collection',
    description: '把 SWF 文件或目录递归导入 _imports，并直接追加到指定合集（不存在则创建）。按 sha256 去重。这是给现有合集补内容的首选入口。',
    inputSchema: {
      type: 'object',
      properties: {
        paths: { type: 'array', items: { type: 'string' }, description: '文件或目录路径列表' },
        collection: { type: 'string', description: '目标合集名称' },
        name: { type: 'string', description: '单个文件时覆盖显示名' },
        data_dir: { type: 'string', description: '覆盖数据目录（测试用）' },
      },
      required: ['paths', 'collection'],
    },
  },
  {
    name: 'search_archive',
    description: '检索 flash.zczc.cz 存档，返回馆藏编号、标题与链接；再用 import_from_url 入库。',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '关键词（作品名、作者等）' },
        limit: { type: 'number', description: '返回条数，默认 10' },
      },
      required: ['keyword'],
    },
  },
  {
    name: 'search_oldswf',
    description: '检索 oldswf.com，返回游戏编号、中文标题与链接；再用 import_from_url 入库。',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '关键词（游戏名等）' },
        limit: { type: 'number', description: '返回条数，默认 10' },
      },
      required: ['keyword'],
    },
  },
  {
    name: 'search_archive_dot_org',
    description: '检索 Internet Archive 的 Flash 存档，返回 identifier、标题与链接；再用 import_from_url 入库。',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '关键词（作品名等）' },
        limit: { type: 'number', description: '返回条数，默认 10' },
      },
      required: ['keyword'],
    },
  },
  {
    name: 'import_from_url',
    description: '给一个存档站链接：自动识别来源（Flash保存计划 / oldswf / Internet Archive），解析标题并下载 SWF，追加到合集。用户丢链接给 agent 时用这个。',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '条目链接或编号（oldswf 编号、czc 馆藏编号、archive.org identifier）' },
        collection: { type: 'string', description: '目标合集名称' },
        name: { type: 'string', description: '覆盖显示名' },
        data_dir: { type: 'string', description: '覆盖数据目录（测试用）' },
      },
      required: ['url'],
    },
  },
  {
    name: 'get_config',
    description: '读取应用外观/布局配置（data/app-config.json）。',
    inputSchema: {
      type: 'object',
      properties: { data_dir: { type: 'string' } },
    },
  },
  {
    name: 'set_config',
    description: '修改外观/布局配置。assignments 为 "ui.columns=3" 形式的列表；或传 preset（bloom/night/album）；传 reset=true 恢复默认。校验失败的值会回退并返回 warnings。',
    inputSchema: {
      type: 'object',
      properties: {
        assignments: { type: 'array', items: { type: 'string' } },
        preset: { type: 'string' },
        reset: { type: 'boolean' },
        data_dir: { type: 'string' },
      },
    },
  },
  {
    name: 'rename_game',
    description: '按 sha256 或文件名后缀修改条目显示名。',
    inputSchema: {
      type: 'object',
      properties: {
        sha256: { type: 'string' },
        file: { type: 'string', description: '文件名或 _imports/ 路径后缀' },
        collection: { type: 'string' },
        name: { type: 'string' },
        data_dir: { type: 'string' },
      },
      required: ['name'],
    },
  },
  {
    name: 'export_collection',
    description: '导出合集：复制 SWF 到目标目录的 _imports 并生成 manifest.json。',
    inputSchema: {
      type: 'object',
      properties: {
        collection: { type: 'string' },
        out: { type: 'string', description: '输出目录' },
        data_dir: { type: 'string' },
      },
      required: ['collection', 'out'],
    },
  },
  {
    name: 'scan_swf',
    description: '递归扫描目录中的 SWF，计算 SHA256 并生成合集清单（JSON）。copy=true 时同时复制到 _imports。旧版清单流程，保留兼容。',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: '要扫描的目录' },
        collection: { type: 'string', description: '合集名称，默认“我的收藏”' },
        copy: { type: 'boolean', description: '是否复制文件到 _imports' },
        data_dir: { type: 'string', description: '覆盖数据目录（测试用）' },
      },
      required: ['dir'],
    },
  },
  {
    name: 'download_by_hash',
    description: '按 SHA256 从公共存档站下载 SWF，校验后写入 _imports，并生成清单（不写入资料库）。',
    inputSchema: {
      type: 'object',
      properties: {
        sha256: { type: 'string', description: '64 位十六进制 SHA256' },
        collection: { type: 'string', description: '合集名称，默认“我的收藏”' },
        data_dir: { type: 'string', description: '覆盖数据目录（测试用）' },
      },
      required: ['sha256'],
    },
  },
  {
    name: 'merge_manifests',
    description: '合并多份合集清单；同名合集合并，按 sha256/file 去重。',
    inputSchema: {
      type: 'object',
      properties: {
        manifests: {
          type: 'array',
          description: '清单文件路径或清单对象',
          items: { type: ['string', 'object'] },
        },
        collection: { type: 'string', description: '可选：把结果重命名为该合集' },
      },
      required: ['manifests'],
    },
  },
];

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

function reply(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function textResult(value, isError = false) {
  return {
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    isError,
  };
}

async function callTool(name, args = {}) {
  const dataDir = args.data_dir ? path.resolve(args.data_dir) : lib.defaultDataDir();
  const collection = args.collection || '我的收藏';

  switch (name) {
    case 'get_paths':
      return {
        dataDir,
        libraryFile: lib.libraryPath(dataDir),
        configFile: lib.configPath(dataDir),
        importsDir: lib.importsDir(dataDir),
        dataDirExists: fs.existsSync(dataDir),
        libraryExists: fs.existsSync(lib.libraryPath(dataDir)),
        importsDirExists: fs.existsSync(lib.importsDir(dataDir)),
        version: SERVER_VERSION,
      };

    case 'list_collections': {
      const library = await lib.readLibrary(dataDir);
      const summary = lib.librarySummary(library);
      if (args.detail) summary.games_list = library.collections;
      return summary;
    }

    case 'add_swf_to_collection': {
      if (!Array.isArray(args.paths) || !args.paths.length) throw new Error('缺少参数 paths');
      const files = [];
      for (const p of args.paths) {
        const abs = path.resolve(p);
        if (!fs.existsSync(abs)) throw new Error('不存在: ' + p);
        if (fs.statSync(abs).isDirectory()) files.push(...await lib.scanDir(abs));
        else files.push(abs);
      }
      const library = await lib.readLibrary(dataDir);
      const results = [];
      for (const file of files) {
        const game = await lib.makeGame(file, { dataDir, copy: true, source: '本地收藏' });
        if (args.name && files.length === 1) game.name = args.name;
        const { added } = lib.addGameToCollection(library, collection, game);
        results.push({ name: game.name, file: game.file, added });
      }
      await lib.writeLibrary(library, dataDir);
      const col = lib.findCollection(library, collection);
      return {
        ok: true,
        collection: col.name,
        added: results.filter((r) => r.added).length,
        skipped: results.filter((r) => !r.added).length,
        total: col.games.length,
        items: results,
      };
    }

    case 'search_archive':
      if (!args.keyword) throw new Error('缺少参数 keyword');
      return lib.searchArchive(args.keyword, { limit: args.limit || 10 });

    case 'search_oldswf':
      if (!args.keyword) throw new Error('缺少参数 keyword');
      return lib.searchOldswf(args.keyword, { limit: args.limit || 10 });

    case 'search_archive_dot_org':
      if (!args.keyword) throw new Error('缺少参数 keyword');
      return lib.searchArchiveDotOrg(args.keyword, { limit: args.limit || 10 });

    case 'import_from_url': {
      if (!args.url) throw new Error('缺少参数 url');
      let game;
      if (/oldswf\.com\/game\/\d+/.test(args.url) || /^\d+$/.test(args.url)) {
        const item = await lib.resolveOldswfItem(args.url);
        game = await lib.downloadFromOldswf(item.id, { dataDir, name: args.name || item.title });
      } else if (/archive\.org\/details\//.test(args.url)) {
        const m = /\/details\/([a-zA-Z0-9_-]+)/.exec(args.url);
        const identifier = m ? m[1] : args.url;
        const item = await lib.resolveArchiveDotOrg(identifier);
        game = await lib.downloadFromArchiveDotOrg(identifier, { dataDir, name: args.name || item.title });
      } else {
        const item = await lib.resolveArchiveItem(args.url);
        game = await lib.downloadSwf(item.sha256, { dataDir, name: args.name || item.title });
      }
      const library = await lib.readLibrary(dataDir);
      const { added } = lib.addGameToCollection(library, collection, game);
      await lib.writeLibrary(library, dataDir);
      const col = lib.findCollection(library, collection);
      const nameHint = lib.nameNeedsReview(game.name) ? '名称可能是哈希或拼音，建议用 rename_game 补上真名' : null;
      return { ok: true, game, collection: col.name, added, total: col.games.length, nameHint };
    }

    case 'get_config':
      return { ok: true, file: lib.configPath(dataDir), config: await lib.readConfig(dataDir) };

    case 'set_config': {
      let config = await lib.readConfig(dataDir);
      if (args.reset) config = lib.defaultConfig();
      if (args.preset) config = lib.applyThemePreset(config, args.preset);
      if (Array.isArray(args.assignments) && args.assignments.length) {
        config = lib.applyConfigPatch(config, args.assignments);
      }
      const res = await lib.writeConfig(config, dataDir);
      return { ok: true, file: res.file, config: res.config, warnings: res.warnings };
    }

    case 'rename_game': {
      if (!args.name) throw new Error('缺少参数 name');
      const library = await lib.readLibrary(dataDir);
      const hit = lib.renameInLibrary(library, {
        sha256: args.sha256 || '',
        localFile: args.file || '',
        collection: args.collection || null,
      }, args.name);
      if (!hit) throw new Error('没有找到条目');
      await lib.writeLibrary(library, dataDir);
      return { ok: true, renamed: hit.name, file: hit.localFile };
    }

    case 'export_collection': {
      if (!args.collection || !args.out) throw new Error('需要 collection 与 out');
      return lib.exportCollection(await lib.readLibrary(dataDir), args.collection, args.out, { dataDir });
    }

    case 'scan_swf': {
      if (!args.dir) throw new Error('缺少参数 dir');
      const files = await lib.scanDir(args.dir);
      const games = [];
      for (const file of files) {
        games.push(await lib.makeGame(file, { dataDir, copy: Boolean(args.copy) }));
      }
      return lib.makeManifest(collection, games);
    }

    case 'download_by_hash': {
      if (!args.sha256) throw new Error('缺少参数 sha256');
      const game = await lib.downloadSwf(args.sha256, { dataDir, name: args.name || '' });
      return lib.makeManifest(collection, [game]);
    }

    case 'merge_manifests': {
      if (!Array.isArray(args.manifests) || !args.manifests.length) throw new Error('缺少参数 manifests');
      const manifests = args.manifests.map((m) => (typeof m === 'string' ? lib.readManifest(m) : m));
      const merged = lib.mergeManifests(manifests);
      if (args.collection) {
        for (const col of merged.collections) col.name = args.collection;
      }
      return merged;
    }

    default:
      throw new Error('未知工具: ' + name);
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let pending = 0;
let inputClosed = false;

function maybeExit() {
  if (inputClosed && pending === 0) process.exit(0);
}

async function handleLine(line) {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }

  const { id, method, params } = message;
  if (method === 'initialize') {
    reply(id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
    });
    return;
  }
  if (method === 'notifications/initialized') return;
  if (method === 'ping') { reply(id, {}); return; }
  if (method === 'tools/list') { reply(id, { tools: TOOLS }); return; }
  if (method === 'tools/call') {
    try {
      const result = await callTool(params?.name, params?.arguments || {});
      reply(id, textResult(result));
    } catch (err) {
      const msg = String(err.message || err);
      const rules = [
        [/^缺少参数/, 'BAD_ARGS'],
        [/不存在/, 'NOT_FOUND'],
        [/未知工具/, 'UNKNOWN_TOOL'],
        [/^没有找到条目/, 'ENTRY_NOT_FOUND'],
        [/^没有这个合集/, 'COLLECTION_NOT_FOUND'],
        [/^download failed/, 'DOWNLOAD_FAILED'],
        [/invalid sha256/, 'INVALID_SHA256'],
      ];
      const hit = rules.find(([re]) => re.test(msg));
      reply(id, textResult({ ok: false, code: hit ? hit[1] : 'ERROR', error: msg }, true));
    }
    return;
  }

  replyError(id, -32601, 'Method not found: ' + method);
}

rl.on('line', (line) => {
  pending++;
  handleLine(line)
    .catch((err) => {
      process.stderr.write(String((err && err.stack) || err) + '\n');
    })
    .finally(() => {
      pending--;
      maybeExit();
    });
});

rl.on('close', () => {
  inputClosed = true;
  maybeExit();
});