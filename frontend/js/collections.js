// 开源版不内置任何具体作品合集；合集由用户导入或通过合集清单创建。
const FALLBACK_COLLECTIONS = []

const FALLBACK_CONFIG = {
    resources: [
        { name: 'Flash保存计划', description: '12,000+ SWF 归档，支持SHA256下载', icon: '📦', url: 'https://flash.zczc.cz' },
        { name: 'Internet Archive', description: '海量 Flash 游戏与动画存档', icon: '🏛️', url: 'https://archive.org/details/softwarelibrary_flash' },
        { name: 'Flashpoint', description: '100,000+ 游戏的终极存档项目', icon: '🎯', url: 'https://bluemaxima.org/flashpoint/' },
        { name: 'Newgrounds', description: '经典 Flash 游戏社区', icon: '🌟', url: 'https://www.newgrounds.com/' },
    ],
    museum: [],
}

let _collectionsCache = null
let _configCache = null
let _loadPromise = null
let _configLoadPromise = null

async function loadCollections() {
    if (_collectionsCache) return _collectionsCache
    if (_loadPromise) return _loadPromise
    _loadPromise = (async () => {
        try {
            const res = await fetch('collections/collections.json')
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            _collectionsCache = await res.json()
            return _collectionsCache
        } catch (e) {
            console.warn('Failed to load collections.json, using fallback:', e)
            _collectionsCache = FALLBACK_COLLECTIONS
            return _collectionsCache
        }
    })()
    return _loadPromise
}

async function loadAppConfig() {
    if (_configCache) return _configCache
    if (_configLoadPromise) return _configLoadPromise
    _configLoadPromise = (async () => {
        try {
            const res = await fetch('collections/app-config.json')
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            _configCache = await res.json()
            return _configCache
        } catch (e) {
            console.warn('Failed to load app-config.json, using fallback:', e)
            _configCache = FALLBACK_CONFIG
            return _configCache
        }
    })()
    return _configLoadPromise
}

function getAllCollections() {
    if (_collectionsCache) return [..._collectionsCache, ...getCustomCollections()]
    return [...FALLBACK_COLLECTIONS, ...getCustomCollections()]
}

function getResources() {
    if (_configCache && _configCache.resources) return _configCache.resources
    return FALLBACK_CONFIG.resources
}

function getMuseumScenes() {
    if (_configCache && _configCache.museum) return _configCache.museum
    return FALLBACK_CONFIG.museum
}

function getCustomCollections() {
    return JSON.parse(localStorage.getItem('flashlite_custom_collections') || '[]')
}

function saveCustomCollections(collections) {
    localStorage.setItem('flashlite_custom_collections', JSON.stringify(collections))
}

function createCustomCollection(name, icon, color) {
    const collections = getCustomCollections()
    const newCol = {
        id: 'custom_' + Date.now(),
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
    collections.push(newCol)
    saveCustomCollections(collections)
    return newCol
}

function deleteCustomCollection(collectionId) {
    const collections = getCustomCollections().filter(c => c.id !== collectionId)
    saveCustomCollections(collections)
}

function updateCustomCollectionGames(collectionId, games) {
    const collections = getCustomCollections()
    const col = collections.find(c => c.id === collectionId)
    if (col) {
        col.games = games
        col.gameCount = games.length
        saveCustomCollections(collections)
    }
}
