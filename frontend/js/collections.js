// ============================================================
// 数据层：合集资料库与外观配置
// v2 起，GUI 与 CLI 共用 data/collections.json 与 data/app-config.json
// localStorage 仅作为旧版本数据的迁移来源
// ============================================================

const LIBRARY_FILE = 'collections.json'
const CONFIG_FILE = 'app-config.json'
const LS_COLLECTIONS = 'flashlite_custom_collections'
const LS_IMPORTS = 'flashlite_imported_games'

const CONFIG_ENUMS = {
    'ui.theme': ['auto', 'light', 'dark'],
    'ui.locale': ['auto', 'zh', 'en'],
    'ui.columns': ['auto', '2', '3', '4'],
    'ui.density': ['comfortable', 'compact'],
    'ui.sidebar': ['expanded', 'collapsed'],
    'ui.playerFit': ['contain', 'width'],
}

const THEME_PRESETS = {
    bloom: { accent: '#e11d48', theme: 'light' },
    night: { accent: '#e11d48', theme: 'dark' },
    album: { accent: '#b45309', theme: 'light' },
}

const FALLBACK_CONFIG = {
    version: 2,
    ui: { accent: '#e11d48', theme: 'auto', locale: 'auto', columns: 'auto', density: 'comfortable', sidebar: 'expanded', playerFit: 'contain' },
    home: { title: '我的 Flash 收藏', subtitle: '收集、整理、随时重温', greeting: true },
    collections: { order: [], hidden: [] },
    resources: [
        { name: 'Flash保存计划', description: 'SWF 数字存档，支持按哈希下载', icon: 'archive', url: 'https://flash.zczc.cz' },
        { name: 'Internet Archive', description: '海量 Flash 游戏与动画存档', icon: 'building', url: 'https://archive.org/details/softwarelibrary_flash' },
        { name: 'Flashpoint', description: '十万级游戏的终极存档项目', icon: 'target', url: 'https://bluemaxima.org/flashpoint/' },
        { name: 'Newgrounds', description: '经典 Flash 创作社区', icon: 'star', url: 'https://www.newgrounds.com/' },
    ],
    museum: [],
}

let _library = { version: 2, collections: [], imports: [] }
let _config = JSON.parse(JSON.stringify(FALLBACK_CONFIG))
let _loaded = false
let _saveTimer = null
let _configCache = _config

function tauriCore() {
    const t = window.__TAURI__
    return t && t.core ? t : null
}

async function readDataJson(name) {
    const t = tauriCore()
    if (!t) {
        try { return localStorage.getItem('flashlite_file_' + name) } catch (_) { return null }
    }
    try { return await t.core.invoke('read_data_json', { name }) } catch (_) { return null }
}

async function writeDataJson(name, content) {
    const t = tauriCore()
    if (!t) {
        localStorage.setItem('flashlite_file_' + name, content)
        return 'localStorage'
    }
    return await t.core.invoke('write_data_json', { name, content })
}

// ---------- 迁移 ----------

function readLegacyList(key) {
    try {
        const raw = JSON.parse(localStorage.getItem(key) || '[]')
        return Array.isArray(raw) ? raw : []
    } catch (_) { return [] }
}

function mergeLegacy(lib, legacyCollections, legacyImports) {
    let changed = false
    for (const legacy of legacyCollections) {
        if (!legacy || !legacy.id) continue
        const existing = lib.collections.find(c => c.id === legacy.id)
        if (!existing) {
            lib.collections.push({
                ...legacy,
                games: (legacy.games || []).map(g => ({ ...g, collectionId: legacy.id })),
            })
            changed = true
            continue
        }
        for (const game of legacy.games || []) {
            const hit = (existing.games || []).some(g => g.id === game.id || (game.sha256 && g.sha256 === game.sha256))
            if (!hit) {
                existing.games = existing.games || []
                existing.games.push({ ...game, collectionId: existing.id })
                changed = true
            }
        }
    }
    for (const game of legacyImports) {
        if (!game || !game.id) continue
        if (!lib.imports.some(g => g.id === game.id)) {
            lib.imports.push(game)
            changed = true
        }
    }
    return changed
}

async function loadCollections() {
    if (_loaded) return _library

    const legacyCollections = readLegacyList(LS_COLLECTIONS)
    const legacyImports = readLegacyList(LS_IMPORTS)
    const raw = await readDataJson(LIBRARY_FILE)

    let lib
    if (raw) {
        try { lib = JSON.parse(raw) } catch (_) { lib = null }
    }
    if (!lib || !Array.isArray(lib.collections)) {
        lib = { version: 2, collections: [], imports: [] }
    }
    lib.imports = Array.isArray(lib.imports) ? lib.imports : []

    const merged = mergeLegacy(lib, legacyCollections, legacyImports)
    for (const col of lib.collections) {
        col.games = Array.isArray(col.games) ? col.games : []
        col.gameCount = col.games.length
        col.isCustom = true
        col.gamesUrl = col.gamesUrl || null
        if (!col.id) col.id = 'custom_' + Math.random().toString(36).slice(2, 10)
        if (!col.color) col.color = '#6c5ce7'
    }
    _library = lib
    _loaded = true

    if (merged || !raw) {
        try {
            await writeDataJson(LIBRARY_FILE, JSON.stringify(_library, null, 2))
            // 迁移成功后清掉旧键，避免两处数据漂移
            localStorage.removeItem(LS_COLLECTIONS)
            localStorage.removeItem(LS_IMPORTS)
        } catch (e) {
            console.warn('写入资料库失败，继续使用内存数据:', e)
        }
    }
    return _library
}

function scheduleSave() {
    clearTimeout(_saveTimer)
    _saveTimer = setTimeout(flushLibrary, 120)
}

async function flushLibrary() {
    clearTimeout(_saveTimer)
    _saveTimer = null
    if (!_loaded) return
    try {
        await writeDataJson(LIBRARY_FILE, JSON.stringify(_library, null, 2))
    } catch (e) {
        console.warn('保存资料库失败:', e)
    }
}

window.flushLibrary = flushLibrary

// ---------- 合集 ----------

function getCustomCollections() {
    return _library.collections
}

function getAllCollections() {
    const hidden = new Set((_config.collections && _config.collections.hidden) || [])
    const order = (_config.collections && _config.collections.order) || []
    const cols = _library.collections.filter(c => !hidden.has(c.id) && !hidden.has(c.name))
    if (!order.length) return [...cols]
    const rank = (c) => {
        const idx = order.indexOf(c.id) >= 0 ? order.indexOf(c.id) : order.indexOf(c.name)
        return idx === -1 ? Number.MAX_SAFE_INTEGER : idx
    }
    return [...cols].sort((a, b) => rank(a) - rank(b))
}

function saveCustomCollections(collections) {
    _library.collections = collections
    for (const col of collections) {
        col.gameCount = (col.games || []).length
    }
    scheduleSave()
}

function createCustomCollection(name, icon, color) {
    const col = {
        id: 'custom_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        name: name,
        nameEn: '',
        description: '自定义合集',
        icon: icon || 'folder',
        color: color || '#6c5ce7',
        gameCount: 0,
        gamesUrl: null,
        games: [],
        isCustom: true,
    }
    _library.collections.push(col)
    scheduleSave()
    return col
}

function deleteCustomCollection(collectionId) {
    _library.collections = _library.collections.filter(c => c.id !== collectionId)
    scheduleSave()
}

function updateCustomCollectionGames(collectionId, games) {
    const col = _library.collections.find(c => c.id === collectionId)
    if (col) {
        col.games = games
        col.gameCount = games.length
        scheduleSave()
    }
}

function findCollectionByName(name) {
    return _library.collections.find(c => c.name === name) || null
}

// ---------- 独立导入 ----------

function getImportedGames() {
    return _library.imports
}

function saveImportedGames(games) {
    _library.imports = games
    scheduleSave()
}

function addImportedGame(gameInfo) {
    _library.imports.push({ ...gameInfo, importTime: Date.now() })
    scheduleSave()
}

function removeImportedGame(idOrFile) {
    _library.imports = _library.imports.filter(g => g.id !== idOrFile && g.localFile !== idOrFile)
    scheduleSave()
}

// ---------- 配置 ----------

function deepMerge(base, patch) {
    const out = JSON.parse(JSON.stringify(base))
    for (const [k, v] of Object.entries(patch || {})) {
        if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
            out[k] = deepMerge(out[k], v)
        } else {
            out[k] = v
        }
    }
    return out
}

function validateConfig(candidate) {
    const def = JSON.parse(JSON.stringify(FALLBACK_CONFIG))
    const cfg = deepMerge(def, candidate || {})
    for (const [dotted, allowed] of Object.entries(CONFIG_ENUMS)) {
        const [group, key] = dotted.split('.')
        cfg[group] = cfg[group] || {}
        const v = String(cfg[group][key])
        cfg[group][key] = allowed.includes(v) ? v : def[group][key]
    }
    const accent = String((cfg.ui && cfg.ui.accent) || '')
    cfg.ui.accent = /^#[0-9a-fA-F]{6}$/.test(accent) ? accent.toLowerCase() : def.ui.accent
    cfg.home = cfg.home || {}
    cfg.home.title = String(cfg.home.title || def.home.title).slice(0, 40)
    cfg.home.subtitle = String(cfg.home.subtitle || '').slice(0, 80)
    cfg.collections = cfg.collections || {}
    cfg.collections.order = Array.isArray(cfg.collections.order) ? cfg.collections.order : []
    cfg.collections.hidden = Array.isArray(cfg.collections.hidden) ? cfg.collections.hidden : []
    cfg.version = 2
    return cfg
}

async function loadAppConfig() {
    const raw = await readDataJson(CONFIG_FILE)
    let parsed = null
    if (raw) {
        try { parsed = JSON.parse(raw) } catch (_) { parsed = null }
    }
    _config = validateConfig(parsed || {})
    _configCache = _config
    if (!raw) {
        try { await writeDataJson(CONFIG_FILE, JSON.stringify(_config, null, 2)) } catch (_) { }
    }
    applyUiConfig()
    return _config
}

async function saveAppConfig(patch) {
    _config = validateConfig(deepMerge(_config, patch || {}))
    try {
        await writeDataJson(CONFIG_FILE, JSON.stringify(_config, null, 2))
    } catch (e) {
        console.warn('保存配置失败:', e)
    }
    applyUiConfig()
    return _config
}

async function resetAppConfig() {
    _config = JSON.parse(JSON.stringify(FALLBACK_CONFIG))
    try { await writeDataJson(CONFIG_FILE, JSON.stringify(_config, null, 2)) } catch (_) { }
    applyUiConfig()
    return _config
}

async function applyThemePreset(presetName) {
    const preset = THEME_PRESETS[presetName]
    if (!preset) return _config
    return saveAppConfig({ ui: { accent: preset.accent, theme: preset.theme } })
}

function getAppConfig() {
    return _config
}

function getResources() {
    return (_config.resources && _config.resources.length) ? _config.resources : FALLBACK_CONFIG.resources
}

function getMuseumScenes() {
    return _config.museum || []
}

function shadeHex(hex, percent) {
    const num = parseInt(hex.replace('#', ''), 16)
    const amt = Math.round(2.55 * percent)
    const clamp = (v) => Math.max(0, Math.min(255, v))
    const r = clamp((num >> 16) + amt)
    const g = clamp(((num >> 8) & 0xff) + amt)
    const b = clamp((num & 0xff) + amt)
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)
}

function resolveTheme(theme) {
    if (theme === 'light' || theme === 'dark') return theme
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyUiConfig() {
    const ui = _config.ui || FALLBACK_CONFIG.ui
    const root = document.documentElement
    const accent = ui.accent || '#e11d48'
    root.style.setProperty('--primary', accent)
    root.style.setProperty('--primary-hover', shadeHex(accent, -12))
    root.dataset.theme = resolveTheme(ui.theme)
    root.dataset.themePref = ui.theme
    root.dataset.columns = ui.columns
    root.dataset.density = ui.density
    root.dataset.sidebar = ui.sidebar
    root.dataset.playerfit = ui.playerFit
    if (typeof setLocale === 'function') setLocale(ui.locale || 'auto')
}

async function reloadUiConfig() {
    const raw = await readDataJson(CONFIG_FILE)
    if (!raw) return _config
    try { _config = validateConfig(JSON.parse(raw)) } catch (_) { return _config }
    applyUiConfig()
    return _config
}

async function reloadLibrary() {
    const raw = await readDataJson(LIBRARY_FILE)
    if (!raw) return _library
    try {
        const parsed = JSON.parse(raw)
        if (!Array.isArray(parsed.collections)) return _library
        _library = parsed
        _library.imports = Array.isArray(_library.imports) ? _library.imports : []
        return _library
    } catch (_) { return _library }
}