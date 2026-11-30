import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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

const UA = 'Mozilla/5.0 (compatible; flashlite-cli/2.0)';

/** Node 的 fetch 不读取系统代理；被网络拦下时回退到系统 curl。 */
function curlDownloadTo(url, dest, timeoutSec = 600) {
  execFileSync('curl', ['-sSL', '--max-time', String(timeoutSec), '-A', UA, '-o', dest, url], {
    stdio: 'pipe',
    timeout: (timeoutSec + 20) * 1000,
  });
}

export async function downloadSwf(sha256, { dataDir = defaultDataDir(), name = '', source = 'Flash保存计划' } = {}) {
  const sha = String(sha256).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha)) {
    throw new Error('invalid sha256: expect 64 hex characters');
  }

  const dir = importsDir(dataDir);
  await fsp.mkdir(dir, { recursive: true });
  const fileName = sha.slice(0, 16) + '.swf';
  const dest = path.join(dir, fileName);

  const urls = [archiveUrl(sha)];
  let lastError = null;

  for (const url of urls) {
    let viaCurl = false;
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA },
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const actual = crypto.createHash('sha256').update(buf).digest('hex');
      if (actual !== sha) throw new Error('sha256 mismatch');
      await fsp.writeFile(dest, buf);
      const thumb = await fetchCoverThumbnail(dataDir, sha, `https://screenshots.flash.homes/${sha}.webp`, 'webp');
      return {
        name: name || 'SWF_' + sha.slice(0, 8),
        file: '_imports/' + fileName,
        sha256: sha,
        size: formatSize(buf.length),
        source,
        category: '休闲',
        thumb: thumb || '',
      };
    } catch (err) {
      lastError = err;
      // 直连失败（常见于需要代理的网络）时改用系统 curl
      try {
        curlDownloadTo(url, dest);
        viaCurl = true;
      } catch (curlErr) {
        lastError = curlErr;
      }
      if (viaCurl) {
        const buf = await fsp.readFile(dest);
        const actual = crypto.createHash('sha256').update(buf).digest('hex');
        if (actual !== sha) {
          await fsp.rm(dest, { force: true });
          lastError = new Error('sha256 mismatch (curl)');
          continue;
        }
        const thumb = await fetchCoverThumbnail(dataDir, sha, `https://screenshots.flash.homes/${sha}.webp`, 'webp');
        return {
          name: name || 'SWF_' + sha.slice(0, 8),
          file: '_imports/' + fileName,
          sha256: sha,
          size: formatSize(buf.length),
          source,
          category: '休闲',
          thumb: thumb || '',
        };
      }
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

// ============================================================
// 共享资料库（GUI 与 CLI 读同一份 data/collections.json）
// ============================================================

export const LIBRARY_FILE = 'collections.json';
export const CONFIG_FILE = 'app-config.json';
export const LIBRARY_VERSION = 2;

export function libraryPath(dataDir = defaultDataDir()) {
  return path.join(dataDir, LIBRARY_FILE);
}

export function configPath(dataDir = defaultDataDir()) {
  return path.join(dataDir, CONFIG_FILE);
}

export function emptyLibrary() {
  return { version: LIBRARY_VERSION, updatedAt: new Date().toISOString(), collections: [], imports: [] };
}

export async function readLibrary(dataDir = defaultDataDir()) {
  const file = libraryPath(dataDir);
  try {
    const raw = await fsp.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.collections)) throw new Error('collections 不是数组');
    parsed.imports = Array.isArray(parsed.imports) ? parsed.imports : [];
    parsed.version = LIBRARY_VERSION;
    return parsed;
  } catch (err) {
    if (err.code === 'ENOENT') return emptyLibrary();
    throw new Error('读取 ' + file + ' 失败: ' + err.message);
  }
}

export async function writeLibrary(library, dataDir = defaultDataDir()) {
  library.version = LIBRARY_VERSION;
  library.updatedAt = new Date().toISOString();
  const file = libraryPath(dataDir);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(library, null, 2) + '\n', 'utf8');
  await fsp.rename(tmp, file);
  return file;
}

function newId(prefix) {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
}

export function findCollection(library, nameOrId) {
  if (!nameOrId) return null;
  return (library.collections || []).find((c) => c.id === nameOrId || c.name === nameOrId) || null;
}

export function ensureCollection(library, name, meta = {}) {
  const existing = (library.collections || []).find((c) => c.name === name);
  if (existing) return existing;
  const col = {
    id: newId('custom'),
    name: name || '我的收藏',
    nameEn: meta.nameEn || '',
    description: meta.description || '',
    icon: meta.icon || 'folder',
    color: meta.color || '#6c5ce7',
    games: [],
  };
  library.collections.push(col);
  return col;
}

/** 把一条 game 追加进合集；按 sha256 或 localFile 去重。 */
export function addGameToCollection(library, collectionName, game) {
  const col = ensureCollection(library, collectionName);
  const key = game.sha256 || game.localFile;
  const dup = (col.games || []).some((g) => (g.sha256 || g.localFile) === key);
  if (dup) return { added: false, collection: col };
  const entry = {
    id: newId('imported'),
    name: game.name || '未命名',
    nameEn: game.nameEn || '',
    description: game.description || '',
    category: game.category || '休闲',
    localFile: game.localFile,
    size: game.size || '',
    year: game.year || 0,
    source: game.source || '本地导入',
    sha256: game.sha256 || '',
    thumb: game.thumb || '',
    thumbSource: game.thumb ? 'cover' : '',
    collectionId: col.id,
  };
  col.games.push(entry);
  return { added: true, collection: col };
}

export function renameInLibrary(library, { sha256, localFile, collection }, newName) {
  const cols = collection ? [findCollection(library, collection)].filter(Boolean) : library.collections || [];
  for (const col of cols) {
    for (const g of col.games || []) {
      const hit = (sha256 && g.sha256 === sha256) || (localFile && (g.localFile || '').endsWith(localFile));
      if (hit) { g.name = newName; return g; }
    }
  }
  for (const g of library.imports || []) {
    const hit = (sha256 && g.sha256 === sha256) || (localFile && (g.localFile || '').endsWith(localFile));
    if (hit) { g.name = newName; return g; }
  }
  return null;
}

export function librarySummary(library) {
  const collections = (library.collections || []).map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description || '',
    color: c.color || '',
    games: (c.games || []).length,
  }));
  return {
    ok: true,
    version: library.version,
    updatedAt: library.updatedAt,
    collections,
    imports: (library.imports || []).length,
    totalGames: collections.reduce((n, c) => n + c.games, 0) + (library.imports || []).length,
  };
}

// ============================================================
// 应用配置（agent 可写的声明式外观/布局）
// ============================================================

export const CONFIG_ENUMS = {
  'ui.theme': ['auto', 'light', 'dark'],
  'ui.locale': ['auto', 'zh', 'en'],
  'ui.columns': ['auto', '2', '3', '4'],
  'ui.density': ['comfortable', 'compact'],
  'ui.sidebar': ['expanded', 'collapsed'],
  'ui.playerFit': ['contain', 'width'],
};

export const THEME_PRESETS = {
  bloom: { accent: '#e11d48', theme: 'light' },
  night: { accent: '#e11d48', theme: 'dark' },
  album: { accent: '#b45309', theme: 'light' },
};

export function defaultConfig() {
  return {
    version: 2,
    ui: { accent: '#e11d48', theme: 'auto', locale: 'auto', columns: 'auto', density: 'comfortable', sidebar: 'expanded', playerFit: 'contain' },
    home: { title: '我的 Flash 收藏', subtitle: '收集、整理、随时重温', greeting: true },
    collections: { order: [], hidden: [] },
    resources: [
      { name: 'Flash保存计划', description: 'SWF 数字存档，支持按哈希下载', icon: 'archive', url: 'https://flash.zczc.cz' },
      { name: 'oldswf', description: '五万多款经典 Flash 小游戏，支持直接下载', icon: 'gamepad', url: 'https://oldswf.com' },
      { name: 'Internet Archive', description: '海量 Flash 游戏与动画存档，可按 identifier 下载', icon: 'building', url: 'https://archive.org/details/softwarelibrary_flash' },
      { name: 'swfchan', description: '老牌 SWF 存档站', icon: 'archive', url: 'https://swfchan.com' },
      { name: 'Flashpoint', description: '十万级游戏的终极存档项目', icon: 'target', url: 'https://bluemaxima.org/flashpoint/' },
      { name: 'Newgrounds', description: '经典 Flash 创作社区', icon: 'star', url: 'https://www.newgrounds.com/' },
    ],
    museum: [],
  };
}

export function mergeConfig(base, patch) {
  const out = JSON.parse(JSON.stringify(base));
  for (const [key, value] of Object.entries(patch || {})) {
    if (value && typeof value === 'object' && !Array.isArray(value) && out[key] && typeof out[key] === 'object' && !Array.isArray(out[key])) {
      out[key] = mergeConfig(out[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** 校验并归一化；越界值回退默认，返回 {config, warnings} */
export function validateConfig(candidate) {
  const def = defaultConfig();
  const warnings = [];
  const cfg = mergeConfig(def, candidate || {});
  for (const [dotted, allowed] of Object.entries(CONFIG_ENUMS)) {
    const [group, key] = dotted.split('.');
    const v = String(cfg[group][key]);
    if (!allowed.includes(v)) {
      warnings.push(`${dotted}=${v} 不合法，回退 ${def[group][key]}`);
      cfg[group][key] = def[group][key];
    } else {
      cfg[group][key] = v;
    }
  }
  const accent = String(cfg.ui.accent || '');
  if (/^#[0-9a-fA-F]{6}$/.test(accent)) {
    cfg.ui.accent = accent.toLowerCase();
  } else {
    warnings.push('ui.accent 需为 #RRGGBB，已回退默认');
    cfg.ui.accent = def.ui.accent;
  }
  cfg.home.title = String(cfg.home.title || def.home.title).slice(0, 40);
  cfg.home.subtitle = String(cfg.home.subtitle || '').slice(0, 80);
  cfg.home.greeting = cfg.home.greeting !== false;
  cfg.collections.order = Array.isArray(cfg.collections.order) ? cfg.collections.order.slice(0, 200) : [];
  cfg.collections.hidden = Array.isArray(cfg.collections.hidden) ? cfg.collections.hidden.slice(0, 200) : [];
  cfg.version = 2;
  return { config: cfg, warnings };
}

export async function readConfig(dataDir = defaultDataDir()) {
  try {
    const raw = await fsp.readFile(configPath(dataDir), 'utf8');
    return validateConfig(JSON.parse(raw)).config;
  } catch (err) {
    return defaultConfig();
  }
}

export async function writeConfig(config, dataDir = defaultDataDir()) {
  const { config: clean, warnings } = validateConfig(config);
  const file = configPath(dataDir);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(clean, null, 2) + '\n', 'utf8');
  await fsp.rename(tmp, file);
  return { file, config: clean, warnings };
}

/** 支持 "ui.columns=3" 形式的点路径赋值 */
export function applyConfigPatch(config, assignments) {
  const next = JSON.parse(JSON.stringify(config));
  for (const item of assignments) {
    const m = /^([a-zA-Z]+)\.([a-zA-Z]+)=(.*)$/.exec(item);
    if (!m) throw new Error('配置格式应为 group.key=value，收到: ' + item);
    const [, group, key, rawValue] = m;
    let value = rawValue;
    if (value === 'true') value = true;
    else if (value === 'false') value = false;
    else if (/^\d+$/.test(value)) value = Number(value);
    next[group] = next[group] || {};
    next[group][key] = value;
  }
  return next;
}

export function applyThemePreset(config, presetName) {
  const preset = THEME_PRESETS[presetName];
  if (!preset) throw new Error('未知预设: ' + presetName + '，可选 ' + Object.keys(THEME_PRESETS).join('/'));
  const next = JSON.parse(JSON.stringify(config));
  next.ui.accent = preset.accent;
  next.ui.theme = preset.theme;
  return next;
}

// ============================================================
// 存档站检索与解析（HTML 解析，站点结构变更时需同步）
// ============================================================

const SITE = 'https://flash.zczc.cz';

async function fetchText(url) {
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': UA },
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} @ ${url}`);
    return await res.text();
  } catch (err) {
    // 直连失败时走系统 curl（读系统代理）
    try {
      return execFileSync('curl', ['-sSL', '--max-time', '40', '-A', UA, url], {
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
        timeout: 60000,
      });
    } catch (_) {
      throw err;
    }
  }
}

function stripTags(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

export async function searchArchive(keyword, { limit = 10 } = {}) {
  const url = `${SITE}/flash?q=${encodeURIComponent(keyword)}`;
  const html = await fetchText(url);
  const items = [];
  const seen = new Set();
  const re = /<a[^>]+href="\/flash\/([0-9A-Z-]{14})"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html)) && items.length < limit) {
    const id = m[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const text = stripTags(m[2]);
    const title = text.replace(/^馆藏编号\s*[0-9A-Z-]{14}\s*/, '').split('又名：')[0].trim();
    items.push({ id, title, url: `${SITE}/flash/${id}` });
  }
  return { ok: true, keyword, total: items.length, items };
}

export async function resolveArchiveItem(urlOrId) {
  let id = urlOrId;
  const m = /\/flash\/([0-9A-Z-]{14})/.exec(urlOrId);
  if (m) id = m[1];
  if (!/^[0-9A-Z-]{14}$/.test(id)) throw new Error('无法识别的馆藏编号或链接: ' + urlOrId);

  const detailUrl = `${SITE}/flash/${id}`;
  const html = await fetchText(detailUrl);
  const text = stripTags(html);
  const sha = (text.match(/SHA-256[^0-9a-f]{0,40}([a-f0-9]{64})/i) || [])[1] || null;
  if (!sha) throw new Error('条目页没有找到 SHA-256: ' + detailUrl);
  const titleMatch = /<title>([^<]*)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1].replace(/\s*·\s*Flash 保存计划\s*$/, '').trim() : id;
  const size = (text.match(/文件大小\s*([\d.]+\s*MB)/) || [])[1] || '';
  const frames = (text.match(/帧数[^\d]{0,8}(\d+)\s*帧/) || [])[1] || '';
  const stage = (text.match(/舞台尺寸\s*(\d+\s*×\s*\d+)/) || [])[1] || '';
  return { ok: true, id, title, sha256: sha, size, frames: frames ? Number(frames) : 0, stage, url: detailUrl };
}

// ============================================================
// oldswf.com 检索与下载
// ============================================================

const OLDSWF = 'https://oldswf.com';

export async function searchOldswf(keyword, { limit = 10 } = {}) {
  const url = `${OLDSWF}/search.php?name=${encodeURIComponent(keyword)}`;
  const html = await fetchText(url);
  const items = [];
  const re = /<a\s+href='\/game\/(\d+)'\s+target='_blank'>([^<]+)<\/a>/g;
  let m;
  while ((m = re.exec(html)) && items.length < limit) {
    items.push({ id: m[1], title: m[2].trim(), url: `${OLDSWF}/game/${m[1]}` });
  }
  if (!items.length) {
    // 备用解析：游戏名在 <div> 里，链接在 <a href='/game/N'>
    const re2 = /href='\/game\/(\d+)'[^>]*>([^<]+)/g;
    while ((m = re2.exec(html)) && items.length < limit) {
      items.push({ id: m[1], title: m[2].trim(), url: `${OLDSWF}/game/${m[1]}` });
    }
  }
  return { ok: true, keyword, total: items.length, items };
}

export async function resolveOldswfItem(urlOrId) {
  let id = urlOrId;
  const m = /\/game\/(\d+)/.exec(urlOrId);
  if (m) id = m[1];
  if (!/^\d+$/.test(id)) throw new Error('无法识别的 oldswf 游戏编号或链接: ' + urlOrId);

  const detailUrl = `${OLDSWF}/game/${id}`;
  const html = await fetchText(detailUrl);
  const titleMatch = /<title>([^<]*)<\/title>/i.exec(html);
  let title = titleMatch ? titleMatch[1].replace(/\s*-\s*oldswf.*$/i, '').trim() : id;
  // SWF 路径在 loadSwf("/data/game/{id}.swf")
  const swfMatch = /loadSwf\("\/data\/game\/(\d+\.swf)"\)/.exec(html);
  const swfPath = swfMatch ? `/data/game/${swfMatch[1]}` : `/data/game/${id}.swf`;
  const swfUrl = `${OLDSWF}${swfPath}`;
  return { ok: true, id, title, swfUrl, url: detailUrl };
}

export async function downloadFromOldswf(id, { dataDir = defaultDataDir(), name = '' } = {}) {
  const item = await resolveOldswfItem(id);
  const dir = importsDir(dataDir);
  await fsp.mkdir(dir, { recursive: true });
  // 从 swfUrl 提取真实文件名
  const swfFileName = path.basename(item.swfUrl);
  const dest = path.join(dir, swfFileName);

  const buf = await downloadBinary(item.swfUrl);
  await fsp.writeFile(dest, buf);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const thumb = await fetchCoverThumbnail(dataDir, sha256, `https://oldswf.com/data/pic/${item.id}.png`, 'png');

  return {
    name: name || item.title,
    file: '_imports/' + swfFileName,
    sha256,
    size: formatSize(buf.length),
    source: 'oldswf',
    category: '休闲',
    thumb: thumb || '',
  };
}

// ============================================================
// Internet Archive 检索与下载
// ============================================================

const ARCHIVE = 'https://archive.org';

export async function searchArchiveDotOrg(keyword, { limit = 10 } = {}) {
  const url = `${ARCHIVE}/advancedsearch.php?q=collection%3Asoftwarelibrary_flash+AND+mediatype%3Asoftware+AND+title%3A%22${encodeURIComponent(keyword)}%22&fl[]=identifier&fl[]=title&rows=${limit}&output=json`;
  const text = await fetchText(url);
  const json = JSON.parse(text);
  const items = (json.response?.docs || []).map((d) => ({
    identifier: d.identifier,
    title: d.title || d.identifier,
    url: `${ARCHIVE}/details/${d.identifier}`,
  }));
  return { ok: true, keyword, total: items.length, items };
}

export async function resolveArchiveDotOrg(urlOrId) {
  let identifier = urlOrId;
  const m = /\/details\/([a-zA-Z0-9_-]+)/.exec(urlOrId);
  if (m) identifier = m[1];
  if (!identifier) throw new Error('无法识别的 Internet Archive identifier 或链接: ' + urlOrId);

  const metaUrl = `${ARCHIVE}/metadata/${identifier}`;
  const text = await fetchText(metaUrl);
  let meta;
  try { meta = JSON.parse(text); } catch { throw new Error('Internet Archive 元数据解析失败: ' + metaUrl); }

  const title = meta.metadata?.title || identifier;
  // 找 SWF 文件
  const files = meta.files || [];
  const swfFile = files.find((f) => f.name?.toLowerCase().endsWith('.swf'));
  if (!swfFile) throw new Error('该条目没有 SWF 文件: ' + identifier);
  const swfUrl = `${ARCHIVE}/download/${identifier}/${swfFile.name}`;
  return { ok: true, identifier, title, swfUrl, swfName: swfFile.name, url: `${ARCHIVE}/details/${identifier}` };
}

export async function downloadFromArchiveDotOrg(identifier, { dataDir = defaultDataDir(), name = '' } = {}) {
  const item = await resolveArchiveDotOrg(identifier);
  const dir = importsDir(dataDir);
  await fsp.mkdir(dir, { recursive: true });
  const fileName = item.swfName;
  const dest = path.join(dir, fileName);

  const buf = await downloadBinary(item.swfUrl);
  await fsp.writeFile(dest, buf);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const thumb = await fetchCoverThumbnail(dataDir, sha256, `${ARCHIVE}/download/${item.identifier}/__ia_thumb.jpg`, 'jpg');

  return {
    name: name || item.title,
    file: '_imports/' + fileName,
    sha256,
    size: formatSize(buf.length),
    source: 'Internet Archive',
    category: '休闲',
    thumb: thumb || '',
  };
}

// ============================================================
// 通用二进制下载（带 curl 回退）
// ============================================================

async function downloadBinary(url, timeoutSec = 600) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status} @ ${url}`);
    return Buffer.from(await res.arrayBuffer());
  } catch (err) {
    // 直连失败时走系统 curl（读系统代理）
    const tmp = path.join(os.tmpdir(), 'flashlite-dl-' + Date.now() + '.bin');
    try {
      execFileSync('curl', ['-sSL', '--max-time', String(timeoutSec), '-A', UA, '-o', tmp, url], {
        stdio: 'pipe',
        timeout: (timeoutSec + 20) * 1000,
      });
      return await fsp.readFile(tmp);
    } catch (curlErr) {
      throw new Error('download failed: ' + (curlErr.message || err.message));
    } finally {
      try { await fsp.rm(tmp, { force: true }); } catch {}
    }
  }
}

// 检测名字是否像哈希或拼音（需要用户/agent 确认或修改）
export function nameNeedsReview(name) {
  if (!name) return true;
  // 纯哈希：8+ 位十六进制
  if (/^[a-f0-9]{8,}$/i.test(name)) return true;
  // 拼音：全小写字母+空格（无大写），无中文
  if (/^[a-z\s]+$/.test(name) && /\s/.test(name) && name.length > 4) return true;
  return false;
}

// ============================================================
// 封面/缩略图（下载端顺手取，甲规则：已有就跳过，绝不覆盖）
// ============================================================

export function thumbsDir(dataDir = defaultDataDir()) {
  return path.join(dataDir, '_thumbs');
}

function findExistingThumb(dataDir, sha256) {
  const base = sha256.slice(0, 16);
  for (const ext of ['png', 'webp', 'jpg', 'jpeg']) {
    const rel = `_thumbs/${base}.${ext}`;
    if (fs.existsSync(path.join(dataDir, rel))) return rel;
  }
  return null;
}

/** 已有 thumb 直接返回；否则抓一次封面存 _thumbs/<sha16>.<ext>。best-effort，失败返回 null。 */
export async function fetchCoverThumbnail(dataDir, sha256, url, ext = 'png') {
  try {
    if (!url || !sha256) return null;
    const existing = findExistingThumb(dataDir, sha256);
    if (existing) return existing;
    const buf = await downloadBinary(url, 60);
    if (!buf || buf.length < 100) return null;
    const dir = thumbsDir(dataDir);
    await fsp.mkdir(dir, { recursive: true });
    const rel = `_thumbs/${sha256.slice(0, 16)}.${ext}`;
    await fsp.writeFile(path.join(dataDir, rel), buf);
    return rel;
  } catch {
    return null;
  }
}

// ============================================================
// 资源站情况说明（供 CLI sources 命令输出，也作为工具自述）
// 只描述下载与取名来源，不含任何抓取步骤，避免被当成爬虫教程。
// ============================================================

export const RESOURCE_STATIONS = [
  {
    name: 'Flash保存计划',
    url: 'https://flash.zczc.cz',
    download: '支持（按馆藏编号或 SHA256）',
    nameSource: '条目详情页标题',
    cover: '支持（screenshots.flash.homes/<sha>.webp）',
    note: '检索靠关键词；条目页给出 SHA256 与标题。',
  },
  {
    name: 'oldswf',
    url: 'https://oldswf.com',
    download: '支持（按游戏编号）',
    nameSource: '游戏页标题（含中文名）',
    cover: '支持（/data/pic/<id>.png）',
    note: '中文名齐全；检索页有登录/验证时，直接用游戏链接最稳。',
  },
  {
    name: 'Internet Archive',
    url: 'https://archive.org/details/softwarelibrary_flash',
    download: '支持（按 identifier）',
    nameSource: '条目 metadata.title',
    cover: '支持（/download/<id>/__ia_thumb.jpg）',
    note: '条目常自带多张截图与封面。',
  },
  {
    name: 'swfchan',
    url: 'https://swfchan.com',
    download: '仅链接（不自动下载）',
    nameSource: '—',
    cover: '—',
    note: '老牌存档站，页面结构不稳，作为人工浏览入口。',
  },
  {
    name: 'Flashpoint',
    url: 'https://bluemaxima.org/flashpoint/',
    download: '仅链接（桌面启动器，无在线接口）',
    nameSource: '—',
    cover: '—',
    note: '以本地客户端为主，不做在线抓取。',
  },
  {
    name: 'Newgrounds',
    url: 'https://www.newgrounds.com',
    download: '仅链接（需官方 API key）',
    nameSource: '—',
    cover: '—',
    note: '创作社区，未配置 API 时仅作浏览入口。',
  },
];

// ============================================================
// 导出合集（复制 SWF + 清单，方便整包交给别人）
// ============================================================

export async function exportCollection(library, collectionName, outDir, { dataDir = defaultDataDir() } = {}) {
  const col = findCollection(library, collectionName);
  if (!col) throw new Error('没有这个合集: ' + collectionName);
  const target = path.resolve(outDir);
  const filesDir = path.join(target, '_imports');
  await fsp.mkdir(filesDir, { recursive: true });
  const games = [];
  for (const g of col.games || []) {
    const src = path.join(dataDir, g.localFile || '');
    const base = path.basename(g.localFile || '');
    if (fs.existsSync(src)) await fsp.copyFile(src, path.join(filesDir, base));
    games.push(g);
  }
  const manifest = makeManifest(col.name, games, { description: col.description, icon: col.icon, color: col.color });
  await writeManifest(manifest, path.join(target, 'manifest.json'));
  return { ok: true, out: target, collection: col.name, games: games.length };
}