import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const ARCHIVE_PRIMARY = 'https://swf.flash.homes';
export const ARCHIVE_FALLBACK = '';

export function archiveUrl(sha) {
  return `https://${sha[0]}.swf.flash.homes/${sha}.swf`;
}

export function defaultDataDir() {
  const local = process.env.LOCALAPPDATA || '';
  if (local) {
    const dir = path.join(local, 'FlashLite', 'data');
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // fall through to app data
    }
  }
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'com.flashlite.desktop');
}

export function importsDir(dataDir = defaultDataDir()) {
  return path.join(dataDir, '_imports');
}

export function isSwf(filePath) {
  return filePath.toLowerCase().endsWith('.swf');
}

export function displayName(filePath) {
  return path.basename(filePath, path.extname(filePath)).replace(/[_\-.]+/g, ' ').trim();
}

export function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + 'MB';
  return Math.max(1, Math.round(bytes / 1024)) + 'KB';
}

export function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export async function scanDir(dir, { recursive = true } = {}) {
  const found = [];
  async function walk(current) {
    const entries = await fsp.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory() && recursive) await walk(full);
      else if (entry.isFile() && isSwf(entry.name)) found.push(full);
    }
  }
  await walk(path.resolve(dir));
  return found.sort();
}

export async function makeGame(filePath, { dataDir = defaultDataDir(), copy = false, source = '本地导入' } = {}) {
  const sha256 = await sha256File(filePath);
  const stat = await fsp.stat(filePath);
  const base = path.basename(filePath);
  let localName = base;

  if (copy) {
    const destDir = importsDir(dataDir);
    await fsp.mkdir(destDir, { recursive: true });
    let dest = path.join(destDir, localName);
    if (fs.existsSync(dest)) {
      const existing = await sha256File(dest);
      if (existing !== sha256) {
        localName = `${path.basename(base, path.extname(base))}_${sha256.slice(0, 8)}.swf`;
        dest = path.join(destDir, localName);
      }
    }
    if (path.resolve(filePath) !== path.resolve(dest)) {
      await fsp.copyFile(filePath, dest);
    }
  }

  return {
    name: displayName(base),
    file: '_imports/' + localName,
    sha256,
    size: formatSize(stat.size),
    source,
    category: '休闲',
  };
}

export function makeManifest(collectionName, games, meta = {}) {
  return {
    version: 1,
    collections: [
      {
        name: collectionName || '我的收藏',
        description: meta.description || '',
        icon: meta.icon || '📁',
        color: meta.color || '#6c5ce7',
        games,
      },
    ],
  };
}

export function mergeManifests(manifests) {
  const byName = new Map();
  for (const manifest of manifests) {
    const cols = Array.isArray(manifest) ? manifest : manifest.collections || [];
    for (const col of cols) {
      const name = col.name || '未命名合集';
      if (!byName.has(name)) {
        byName.set(name, {
          name,
          description: col.description || '',
          icon: col.icon || '📁',
          color: col.color || '#6c5ce7',
          games: [],
        });
      }
      const target = byName.get(name);
      const seen = new Set(target.games.map((g) => g.sha256 || g.file));
      for (const game of col.games || []) {
        const key = game.sha256 || game.file;
        if (key && seen.has(key)) continue;
        target.games.push(game);
        if (key) seen.add(key);
      }
    }
  }
  return { version: 1, collections: [...byName.values()] };
}

export async function downloadSwf(sha256, { dataDir = defaultDataDir() } = {}) {
  const sha = String(sha256).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha)) {
    throw new Error('invalid sha256: expect 64 hex characters');
  }

  const urls = [archiveUrl(sha)];
  let lastError = null;

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'flashlite-cli/1.1' },
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const actual = crypto.createHash('sha256').update(buf).digest('hex');
      if (actual !== sha) throw new Error('sha256 mismatch');

      const dir = importsDir(dataDir);
      await fsp.mkdir(dir, { recursive: true });
      const fileName = sha.slice(0, 16) + '.swf';
      await fsp.writeFile(path.join(dir, fileName), buf);

      return {
        name: 'SWF_' + sha.slice(0, 8),
        file: '_imports/' + fileName,
        sha256: sha,
        size: formatSize(buf.length),
        source: 'Flash保存计划',
        category: '休闲',
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error('download failed: ' + (lastError ? lastError.message : 'unknown'));
}

export function readManifest(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export async function writeManifest(manifest, filePath) {
  await fsp.mkdir(path.dirname(path.resolve(filePath)), { recursive: true });
  await fsp.writeFile(filePath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}