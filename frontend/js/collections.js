const FALLBACK_COLLECTIONS = [
    { id: 'aobi-island', name: '奥比岛小游戏合集', nameEn: 'Aobi Island Games', description: '重温奥比岛的经典 Flash 小游戏，全部本地运行', icon: '🏝️', color: '#FF6B6B', gameCount: 10, gamesUrl: 'collections/aobi-island/games.json' },
    { id: 'roco-kingdom', name: '洛克王国小游戏合集', nameEn: 'Roco Kingdom Games', description: '洛克王国经典 Flash 小游戏与场景，魔法世界的回忆', icon: '🧙', color: '#7E57C2', gameCount: 4, gamesUrl: 'collections/roco-kingdom/games.json' },
    { id: 'classic-chinese', name: '经典中文游戏精选', nameEn: 'Classic Chinese Games', description: '那些年我们一起玩过的经典中文 Flash 小游戏', icon: '🎮', color: '#FF9800', gameCount: 22, gamesUrl: 'collections/classic-chinese/games.json' },
    { id: 'classic-mv', name: '经典歌曲MV合集', nameEn: 'Classic Song MVs', description: '2000年代风靡网络的经典Flash音乐动画MV，一代人的青春旋律', icon: '🎵', color: '#E91E63', gameCount: 22, gamesUrl: 'collections/classic-mv/games.json' },
    { id: 'classic-animation', name: '经典动画合集', nameEn: 'Classic Animations', description: '闪客时代的传奇动画作品——小小、大话李白、妖言等经典系列', icon: '🎬', color: '#1ABC9C', gameCount: 21, gamesUrl: 'collections/classic-animation/games.json' },
]

const FALLBACK_CONFIG = {
    resources: [
        { name: 'Flash保存计划', description: '12,000+ SWF 归档，支持SHA256下载', icon: '📦', url: 'https://flash.zczc.cz' },
        { name: 'Internet Archive', description: '海量 Flash 游戏与动画存档', icon: '🏛️', url: 'https://archive.org/details/softwarelibrary_flash' },
        { name: 'Flashpoint', description: '100,000+ 游戏的终极存档项目', icon: '🎯', url: 'https://bluemaxima.org/flashpoint/' },
        { name: 'Newgrounds', description: '经典 Flash 游戏社区', icon: '🌟', url: 'https://www.newgrounds.com/' },
    ],
    museum: [
        { id: 'mofa_xueyuan', name: '魔法学院', nameEn: 'Magic Academy', file: 'magic_academy.swf', desc: '洛克王国的心脏，小魔法师们学习魔法的地方。' },
        { id: 'tushuguan', name: '图书馆', nameEn: 'Library', file: 'library.swf', desc: '藏有无数魔法典籍的巨大图书馆。' },
        { id: 'fengji_weiyuan', name: '风纪委员会所', nameEn: 'Discipline Committee Office', file: 'discipline_office.swf', desc: '维护洛克王国秩序的机构。' },
        { id: 'jinji_shufang', name: '禁忌的书房', nameEn: 'Forbidden Study', file: 'forbidden_study.swf', desc: '尘封着黑暗魔法知识的禁地。' },
        { id: 'tongxin_shanding', name: '同心山顶', nameEn: 'Heart Mountain Summit', file: 'heart_summit.swf', desc: '洛克王国最高的山峰。' },
    ],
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
        icon: icon || '📁',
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
