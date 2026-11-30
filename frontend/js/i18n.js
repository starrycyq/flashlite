// ============================================================
// i18n：中文为源文案，英文通过字典替换
// 设计：静态 HTML 用文本节点翻译，动态文案统一走 tr()
// ============================================================

const LOCALES = ['auto', 'zh', 'en']

const EN = {
    // 导航与通用
    '首页': 'Home',
    '已导入的游戏': 'Imported',
    '关于': 'About',
    '资源站': 'Archives',
    '返回': 'Back',
    '返回列表': 'Back to list',
    '合集': 'Collections',
    '导入': 'Import',
    '导入 SWF': 'Import SWF',
    '本地导入': 'Local files',
    '从网络下载': 'Download',
    '合集清单': 'Manifest',
    '归类到：': 'Add to:',
    '独立导入目录': 'Imported (no collection)',
    '新建合集': 'New collection',
    '点击选择 SWF 文件': 'Click to choose SWF files',
    '导入结果': 'Import result',
    '立即游玩': 'Play now',
    '从 Flash保存计划 下载': 'Download from the archive',
    '输入 SHA256 哈希...': 'SHA256 hash...',
    '显示名称（可选，留空则用哈希命名）': 'Display name (optional)',
    '下载': 'Download',
    '下载中...': 'Downloading...',
    '合集名称': 'Collection name',
    '例如：我的收藏': 'e.g. My childhood',
    '图标': 'Icon',
    '颜色': 'Color',
    '创建合集': 'Create collection',
    '编辑游戏信息': 'Edit entry',
    '名称': 'Name',
    '英文名（可选）': 'English name (optional)',
    '描述': 'Description',
    '分类': 'Category',
    '卡片颜色': 'Card color',
    '归类到合集': 'Collection',
    '保存修改': 'Save',
    '存档管理': 'Saves',
    '备份全部存档': 'Back up all saves',
    '恢复存档': 'Restore saves',
    '正在扫描存档...': 'Scanning saves...',
    '操作说明': 'Controls',
    '用 Flash Player 打开': 'Open with Flash Player',
    '全屏': 'Fullscreen',
    '退出': 'Exit',
    '关于 FlashLite': 'About FlashLite',
    '致谢': 'Credits',
    '轻量本地 Flash 游戏收藏 · 即拖即玩': 'A lightweight local Flash library. Drag, drop, play.',
    '本合集中的所有 Flash 游戏（.swf）文件均来自互联网公开存档，版权归原作者所有。': 'All SWF files come from public internet archives. Copyright belongs to the original authors.',
    'FlashLite 是一个非盈利的怀旧向开源项目，仅供个人收藏与学习交流。': 'FlashLite is a non-profit open-source project for personal archiving and learning.',
    '如果您是版权方且不希望作品被收录，请联系我们移除。': 'If you are a rights holder and want a work removed, please contact us.',
    'Powered by': 'Powered by',
    '关于我们': 'About',
    '确认操作': 'Confirm',
    '取消': 'Cancel',
    '确定': 'OK',
    '搜索游戏...': 'Search games...',
    '删除合集': 'Delete collection',
    '恢复默认': 'Reset to defaults',
    '外观与布局': 'Appearance',

    // 外观面板
    '主题': 'Theme',
    '跟随系统': 'System',
    '浅色': 'Light',
    '深色': 'Dark',
    '预设': 'Presets',
    '原味红': 'Original',
    '暗夜': 'Night',
    '相册米': 'Album',
    '主题色': 'Accent',
    '每行卡片数': 'Cards per row',
    '自动': 'Auto',
    '密度': 'Density',
    '舒适': 'Comfortable',
    '紧凑': 'Compact',
    '侧边栏': 'Sidebar',
    '展开': 'Expanded',
    '收起图标': 'Icons only',
    '首页标题': 'Home title',
    '语言': 'Language',
    '简体中文': '简体中文',
    'English': 'English',
    '这里的设置写在 data/app-config.json，agent 也可以直接改这个文件。': 'These settings live in data/app-config.json — an agent can edit that file directly.',

    // 空状态与引导
    '还没有合集': 'No collections yet',
    'FlashLite 不内置任何 SWF 内容。先导入你自己的收藏，或载入一份合集清单。': 'FlashLite ships with no SWF content. Import your own files or load a manifest.',
    '导入 SWF': 'Import SWF',
    '按 SHA256 下载': 'Download by SHA256',
    '从公共存档站按哈希获取': 'Fetch from a public archive by hash',
    '自动建立合集': 'Create collections',
    '可随时重命名、归类': 'Rename and group anytime',
    '导入合集清单': 'Import manifest',
    '还没有导入游戏': 'Nothing imported yet',
    '款游戏': 'games',
    '即将到来': 'Coming soon',

    // 播放与错误
    '该游戏文件未随安装包提供': 'This file was not bundled with the app',
    'SWF 文件无效或已损坏，无法播放': 'This SWF file is invalid or corrupted and cannot be played',
    '文件缺失': 'File missing',
    '加载失败': 'Failed to load',

    // 提示
    '下载成功': 'Download complete',
    '下载失败': 'Download failed',
    '请输入完整的 64 位 SHA256 哈希': 'Enter a full 64-character SHA256 hash',
    '已导入': 'Imported',
    '已删除': 'Deleted',
    '已保存': 'Saved',
    '已从合集移除': 'Removed from collection',
    '已删除合集': 'Collection deleted',
    '检测到外部更新，已刷新': 'External changes detected — refreshed',
    '已恢复默认外观': 'Appearance reset',
    '已套用预设': 'Preset applied',
    '请选择文件': 'Choose a file',
    '清单不是有效的 JSON 文件': 'Manifest is not valid JSON',
    '清单里没有合集': 'No collections in this manifest',
    '请输入游戏名称': 'Enter a name',
    '请输入合集名称': 'Enter a collection name',
    '文件夹为空': 'Folder is empty',

    // 复合文案（用 {x} 占位）
    '{n} 款游戏': '{n} games',
    '0 款游戏': '0 games',
    '确定删除合集「{name}」？其中的游戏文件不会被删除。': 'Delete the collection "{name}"? The SWF files are kept.',
    '已删除合集「{name}」': 'Deleted collection "{name}"',
    '确定从合集移除「{name}」？': 'Remove "{name}" from this collection?',
    '确定删除「{name}」？若没有其他合集引用，会同时删除 SWF 文件。': 'Delete "{name}"? The SWF file is removed only if no other collection uses it.',
    '找不到该游戏的 SWF 文件，请先在「导入」中导入同名文件，或按 SHA256 下载后重试': 'SWF file not found. Import the same file, or download it by SHA256.',
    '合集「{name}」已创建！可以通过「+ 导入」添加游戏': 'Collection "{name}" created. Use "+ Import" to add games.',
    '已备份 {n} 个存档': 'Backed up {n} saves',
    '已恢复 {n} 个存档': 'Restored {n} saves',
    '删除存档': 'Delete save',
    '确定删除存档「{name}」？': 'Delete save "{name}"?',
    '已导入 {c} 个合集、{g} 个条目': 'Imported {c} collections, {g} entries',
    '加载中...': 'Loading...',
    '返回首页': 'Back to home',
    '通过本地导入或下载的游戏，包含所有合集标记': 'Games imported or downloaded, with their collection tags',
    '自定义': 'Custom',
    '场景导览': 'Scene tour',
    '从 Flash保存计划 下载': 'Download from flash.zczc.cz',
    '下载成功，共 {n} 字节': 'Download complete, {n} bytes',
    '下载中 {p}%（{a} / {b} MB）': 'Downloading {p}% ({a} / {b} MB)',
    '下载中（{a} MB）': 'Downloading ({a} MB)',
    '失败：{msg}': 'Failed: {msg}',
    '下载失败: {msg}': 'Download failed: {msg}',
    '搜索 {name} 中的游戏...': 'Search {name}...',
    '搜索已导入游戏...': 'Search imported games...',
    '暂无游戏': 'No games yet',
    '点击右上角「+ 导入」按钮添加游戏': 'Use "+ Import" in the top right to add games.',
    '移除游戏': 'Remove game',
    '删除游戏': 'Delete game',
    '已从合集移除': 'Removed',
    '已移除条目，文件仍被其他合集使用': 'Entry removed; the file is still used by other collections',
    '已删除游戏和文件': 'Game and file deleted',
    '无法确定当前游戏路径': 'Cannot resolve the game path',
    'Flash Player 启动仅限桌面应用': 'Flash Player launch works only in the desktop app',
    '启动失败: {msg}': 'Failed to start: {msg}',
    '没有存档可备份': 'No saves to back up',
    '无效的备份文件格式': 'Invalid backup file',
    '恢复失败: {msg}': 'Restore failed: {msg}',
    '场景导览暂无数据，可在 app-config.json 中配置 museum 场景': 'No scenes configured. Add a "museum" array in app-config.json.',
    '暂无存档数据': 'No saves yet',
    '该游戏文件未随安装包提供，请先导入或下载': 'This file is not bundled. Import it or download it first.',
    '已导出 {n} 个合集': 'Exported {n} collections',
    '成功导入 {n} 个 SWF 文件': 'Imported {n} SWF files',
    '请选择一个或多个 SWF 文件': 'Choose one or more SWF files',
    '不支持的文件类型': 'Unsupported file type',
    '收藏': 'Saved',
    '已保存到本地': 'Saved locally',
    '删除': 'Delete',
    '拖拽或选择文件，支持多选': 'Drag or choose files, multi-select',
    'Flash保存计划': 'Flash Archive',
    'SWF 数字存档，支持按哈希下载': 'SWF archive with hash-based downloads',
    'oldswf': 'oldswf',
    '五万多款经典 Flash 小游戏，支持直接下载': '50k+ classic Flash games, direct download',
    '海量 Flash 游戏与动画存档，可按 identifier 下载': 'Massive Flash game and animation archive, downloadable by identifier',
    'swfchan': 'swfchan',
    '老牌 SWF 存档站': 'Long-running SWF archive',
    '十万级游戏的终极存档项目': 'The ultimate archive of 100k+ games',
    '经典 Flash 创作社区': 'Classic Flash creator community',
    '按 SHA256 下载': 'Download by SHA256',
    '我的 Flash 收藏': 'My Flash Library',
    '哈希': 'hash',
}

const EN_LOWER = new Map(Object.entries(EN).map(([k, v]) => [k.trim(), v]))

const EN_HTML = {
    'import.listHint': 'A manifest contains only collection metadata, no SWF files. File fields are normalized to <code>_imports/filename</code>; import the matching SWFs to play.',
    'import.downloadHint': 'Source: <a href="https://flash.zczc.cz" target="_blank">flash.zczc.cz</a> — fetch the original file by SHA256. To import a link directly, ask an agent to run <code>from-url</code>.',
    'about.creditsNote': 'FlashLite is a non-profit open-source project for personal archiving and learning.',
}

let _locale = 'zh'
let _nodeOrig = new WeakMap()

function normalizeLocale(value) {
    const v = String(value || 'auto').toLowerCase()
    if (v === 'zh' || v === 'en') return v
    const nav = (navigator.language || 'zh').toLowerCase()
    return nav.startsWith('zh') ? 'zh' : 'en'
}

function getLocale() { return _locale }

function setLocale(value) {
    _locale = normalizeLocale(value)
    document.documentElement.lang = _locale === 'zh' ? 'zh-CN' : 'en'
    translateDom(document)
    document.dispatchEvent(new CustomEvent('flashlite:locale', { detail: _locale }))
}

/** 动态文案：中文为键，英文查表 */
function tr(text, vars) {
    if (_locale === 'zh') return vars ? formatText(text, vars) : text
    let out = text
    const hit = EN_LOWER.get(String(text).trim())
    if (hit) out = hit
    return vars ? formatText(out, vars) : out
}

function formatText(template, vars) {
    return String(template).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? String(vars[k]) : m))
}

function translateTextNode(node) {
    if (!node || node.nodeType !== 3) return
    const raw = node.nodeValue
    const trimmed = raw.trim()
    if (!trimmed) return
    if (!_nodeOrig.has(node)) _nodeOrig.set(node, raw)
    const original = _nodeOrig.get(node)
    if (_locale === 'zh') {
        if (node.nodeValue !== original) node.nodeValue = original
        return
    }
    const hit = EN_LOWER.get(original.trim())
    if (!hit) return
    const lead = original.match(/^\s*/)[0]
    const tail = original.match(/\s*$/)[0]
    node.nodeValue = lead + hit + tail
}

function translateAttributes(root) {
    const attrs = ['placeholder', 'title', 'aria-label']
    for (const el of root.querySelectorAll('[placeholder],[title],[aria-label]')) {
        for (const attr of attrs) {
            const value = el.getAttribute(attr)
            if (!value) continue
            const storeKey = 'data-orig-' + attr
            if (!el.hasAttribute(storeKey)) el.setAttribute(storeKey, value)
            const orig = el.getAttribute(storeKey)
            if (_locale === 'zh') {
                el.setAttribute(attr, orig)
            } else {
                const hit = EN_LOWER.get(orig.trim())
                el.setAttribute(attr, hit || orig)
            }
        }
    }
}

function translateDom(root) {
    const scope = root || document
    for (const el of scope.querySelectorAll('[data-i18n-html]')) {
        const key = el.getAttribute('data-i18n-html')
        if (!el.hasAttribute('data-orig-html')) el.setAttribute('data-orig-html', el.innerHTML)
        el.innerHTML = _locale === 'zh' ? el.getAttribute('data-orig-html') : (EN_HTML[key] || el.getAttribute('data-orig-html'))
    }
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            const parent = node.parentElement
            if (!parent) return NodeFilter.FILTER_REJECT
            const tag = parent.tagName
            if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'PRE' || tag === 'CODE') return NodeFilter.FILTER_REJECT
            return NodeFilter.FILTER_ACCEPT
        },
    })
    const nodes = []
    while (walker.nextNode()) nodes.push(walker.currentNode)
    for (const node of nodes) translateTextNode(node)
    translateAttributes(scope)
}