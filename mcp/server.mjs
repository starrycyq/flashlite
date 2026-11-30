#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import * as lib from '../cli/lib.mjs';

const SERVER_NAME = 'flashlite';
const SERVER_VERSION = '1.1.0';

const TOOLS = [
  {
    name: 'get_paths',
    description: '返回 FlashLite 的数据目录与 _imports 目录，便于确认 CLI/GUI 写入位置。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'scan_swf',
    description: '递归扫描目录中的 SWF，计算 SHA256 并生成合集清单（JSON）。copy=true 时同时复制到 _imports。',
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
    name: 'import_swf',
    description: '把一个或多个 SWF 复制到 _imports，并生成合集清单。',
    inputSchema: {
      type: 'object',
      properties: {
        files: { type: 'array', items: { type: 'string' }, description: 'SWF 文件路径列表' },
        collection: { type: 'string', description: '合集名称，默认“我的收藏”' },
        data_dir: { type: 'string', description: '覆盖数据目录（测试用）' },
      },
      required: ['files'],
    },
  },
  {
    name: 'download_by_hash',
    description: '按 SHA256 从公共存档站下载 SWF，校验后写入 _imports，并生成清单。',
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
        importsDir: lib.importsDir(dataDir),
        dataDirExists: fs.existsSync(dataDir),
        importsDirExists: fs.existsSync(lib.importsDir(dataDir)),
      };

    case 'scan_swf': {
      if (!args.dir) throw new Error('缺少参数 dir');
      const files = await lib.scanDir(args.dir);
      const games = [];
      for (const file of files) {
        games.push(await lib.makeGame(file, { dataDir, copy: Boolean(args.copy) }));
      }
      return lib.makeManifest(collection, games);
    }

    case 'import_swf': {
      if (!Array.isArray(args.files) || !args.files.length) throw new Error('缺少参数 files');
      const games = [];
      for (const file of args.files) {
        if (!fs.existsSync(file)) throw new Error('文件不存在: ' + file);
        games.push(await lib.makeGame(file, { dataDir, copy: true }));
      }
      return lib.makeManifest(collection, games);
    }

    case 'download_by_hash': {
      if (!args.sha256) throw new Error('缺少参数 sha256');
      const game = await lib.downloadSwf(args.sha256, { dataDir });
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
      reply(id, textResult({ ok: false, error: err.message }, true));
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