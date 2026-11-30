window.RufflePlayer = window.RufflePlayer || {}
const RUFFLE_BASE_CONFIG = {
    quality: 'high', wmode: 'window', letterbox: 'on', splashScreen: false,
    preloader: false, unmuteOverlay: 'hidden', allowScriptAccess: true,
    backgroundColor: '#e8eaee', forceWebGL: false, autoplay: 'auto',
}
window.RufflePlayer.config = { ...RUFFLE_BASE_CONFIG }

const PERF_OPTIMIZED_GAMES = new Set(['obi_bing_kuai_mi_zhen'])

function getRuffleConfigForGame(gameId) {
    return PERF_OPTIMIZED_GAMES.has(gameId) ? { quality: 'low' } : null
}

const state = {
    ruffleInstance: null,
    currentCollectionId: null,
    currentGames: [],
    currentGame: null,
    currentBaseUrl: '',
    currentGameControls: '',
    currentMuseumIndex: 0,
    museumBaseUrl: '',
    showingError: false,
    ruffleLoaded: false,
    playToken: 0,
    isFullscreen: false,
    lastImportedGame: null,
    importedGames: [],
    currentPage: 'home',
    prevPage: null,
    fpAvailable: false,
}

const tauri = window.__TAURI__ || null

function invokeTauri(cmd, args) {
    if (!tauri || !tauri.core || !tauri.core.invoke) {
        return Promise.reject('Tauri API not available')
    }
    return tauri.core.invoke(cmd, args)
}

const CATEGORY_ICONS = {
    '模拟经营': 'package', '经营': 'package', '休闲益智': 'grid', '益智休闲': 'grid',
    '益智': 'grid', '动作休闲': 'bolt', '动作冒险': 'bolt', '动作': 'bolt',
    '敏捷': 'star', '射击': 'target', '格斗': 'shield', '塔防': 'shield',
    'RPG': 'shield', '棋牌': 'grid', '休闲': 'gamepad', '博物馆': 'gem',
}

const EMOJI_ICON_MAP = {
    '📁': 'folder', '⭐': 'star', '❤️': 'heart', '🎮': 'gamepad', '🎯': 'target',
    '🏆': 'trophy', '💎': 'gem', '🔥': 'fire', '🏝️': 'grid', '🧙': 'star',
    '🎵': 'music', '🎬': 'film', '📦': 'package',
}

function svgIcon(name, cls) {
    return '<svg class="' + (cls || 'icon') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>'
}

function iconFromValue(value, fallback) {
    if (!value) return fallback || 'folder'
    if (/^[a-z][a-z-]*$/.test(value)) return value
    return EMOJI_ICON_MAP[value] || fallback || 'folder'
}

function colIcon(cat) { return svgIcon(CATEGORY_ICONS[cat] || 'gamepad') }

// SWF 通过自定义协议提供：打包后前端目录是只读嵌入资源，静态服务无法读取导入文件。
const SWF_PROTOCOL_ORIGIN = /Windows/i.test(navigator.userAgent)
    ? 'http://flashlite.localhost'
    : 'flashlite://localhost'

function swfProtocolUrl(localFile) {
    if (!tauri || !localFile) return null
    if (localFile.startsWith('_imports/')) {
        return SWF_PROTOCOL_ORIGIN + '/swf/imports/' + encodeURIComponent(localFile.slice('_imports/'.length))
    }
    if (localFile.startsWith('collections/')) {
        const rel = localFile.slice('collections/'.length)
        return SWF_PROTOCOL_ORIGIN + '/swf/collection/' + rel.split('/').map(encodeURIComponent).join('/')
    }
    return null
}

function thumbUrl(thumbPath) {
    if (!thumbPath) return null
    if (!tauri) return null
    if (thumbPath.startsWith('_thumbs/')) {
        return SWF_PROTOCOL_ORIGIN + '/thumb/' + thumbPath.slice('_thumbs/'.length)
    }
    return null
}

// ===================== 缩略图生成 =====================

const _thumbCache = new Set()  // 正在生成中的 sha256
const _thumbDone = new Set()   // 已生成或已跳过的 sha256

async function generateThumbnail(game) {
    if (!tauri || !game.sha256 || !game.localFile) { console.log('thumb skip: no tauri/sha/localFile'); return }
    if (_thumbDone.has(game.sha256) || _thumbCache.has(game.sha256)) return
    _thumbCache.add(game.sha256)
    console.log('thumb gen start:', game.name, game.sha256.slice(0,8))

    try {
        // 创建隐藏的 Ruffle player
        const container = document.createElement('div')
        container.style.cssText = 'position:fixed;left:-9999px;top:0;width:400px;height:300px;overflow:hidden;z-index:-1;'
        document.body.appendChild(container)
        const player = window.RufflePlayer.newest().createPlayer()
        player.style.cssText = 'width:400px;height:300px;'
        container.appendChild(player)

        const swfUrl = swfProtocolUrl(game.localFile)
        if (!swfUrl) { console.log('thumb skip: no swfUrl'); container.remove(); _thumbDone.add(game.sha256); return }
        console.log('thumb loading:', swfUrl)

        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('timeout')), 15000)
            player.addEventListener('loadeddata', () => {
                console.log('thumb loadeddata fired')
                setTimeout(() => { clearTimeout(timer); resolve() }, 800)
            })
            player.addEventListener('error', (e) => { console.log('thumb error event'); clearTimeout(timer); reject(new Error('load error')) })
            player.load(swfUrl)
        })

        // 尝试抓取非黑帧：采样最多 8 帧
        const canvas = player.shadowRoot?.querySelector('canvas') || player.querySelector('canvas') || document.querySelector('canvas')
        if (!canvas) { console.log('thumb no canvas found'); container.remove(); _thumbDone.add(game.sha256); return }
        console.log('thumb canvas found:', canvas.width, 'x', canvas.height)

        const tmpCanvas = document.createElement('canvas')
        tmpCanvas.width = 300
        tmpCanvas.height = Math.round(300 * (canvas.height / canvas.width)) || 225
        const ctx = tmpCanvas.getContext('2d')
        let bestFrame = null
        let bestVariance = 0

        for (let i = 0; i < 8; i++) {
            try { ctx.drawImage(canvas, 0, 0, tmpCanvas.width, tmpCanvas.height) } catch (_) { break }
            const imgData = ctx.getImageData(0, 0, tmpCanvas.width, tmpCanvas.height)
            let sum = 0, sumSq = 0
            const step = 4 * 10 // 每 10 个像素采样一次
            let count = 0
            for (let j = 0; j < imgData.data.length; j += step) {
                const r = imgData.data[j], g = imgData.data[j + 1], b = imgData.data[j + 2]
                const lum = (r + g + b) / 3
                sum += lum; sumSq += lum * lum; count++
            }
            if (count > 0) {
                const mean = sum / count
                const variance = sumSq / count - mean * mean
                if (variance > bestVariance) { bestVariance = variance; bestFrame = tmpCanvas.toDataURL('image/png') }
            }
            // 让动画继续走几帧
            if (player.play) { try { player.play() } catch (_) {} }
            await new Promise(r => setTimeout(r, 300))
        }

        if (bestFrame && bestVariance > 10) {
            console.log('thumb saving:', bestVariance)
            // 提取 base64 数据
            const base64 = bestFrame.split(',')[1]
            const thumbName = game.sha256.slice(0, 16) + '.png'
            await tauri.core.invoke('write_thumbnail', { filename: thumbName, dataBase64: base64 })
            // 更新 library
            game.thumb = '_thumbs/' + thumbName
            const lib = await reloadLibrary()
            for (const col of lib.collections) {
                for (const g of col.games) {
                    if (g.sha256 === game.sha256) g.thumb = game.thumb
                }
            }
            for (const g of lib.imports) {
                if (g.sha256 === game.sha256) g.thumb = game.thumb
            }
            await flushLibrary()
        } else {
            console.log('thumb no good frame:', bestVariance)
        }
        _thumbDone.add(game.sha256)
    } catch (e) {
        console.log('thumb error:', e.message)
        _thumbDone.add(game.sha256)
    } finally {
        _thumbCache.delete(game.sha256)
    }
}

async function ensureThumbnails(games) {
    if (!tauri) return
    const missing = games.filter(g => g.localFile && !g.thumb && g.sha256 && !_thumbDone.has(g.sha256))
    if (!missing.length) return
    // 最多同时生成 2 个，避免卡顿
    for (let i = 0; i < missing.length; i += 2) {
        const batch = missing.slice(i, i + 2)
        await Promise.all(batch.map(g => generateThumbnail(g)))
        // 重新渲染当前可见的卡片
        if (state.currentGames) renderGameCards(state.currentGames, state.currentBaseUrl || '')
    }
}

function escHtml(s) { return String(s).replace(/["&<>]/g, c => ({ '"': '&quot;', '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c)) }

// ===================== TOAST =====================

function showToast(msg, type, duration) {
    type = type || 'info'
    duration = duration || 4000
    msg = tr(msg)
    const container = document.getElementById('toast-container')
    const t = document.createElement('div')
    t.className = 'toast toast-' + type
    t.innerHTML = msg
    container.appendChild(t)
    requestAnimationFrame(() => t.classList.add('toast-visible'))
    setTimeout(() => {
        t.classList.remove('toast-visible')
        t.classList.add('toast-hiding')
        setTimeout(() => t.remove(), 300)
    }, duration)
}

let confirmResolve = null

function showConfirm(title, message) {
    return new Promise(resolve => {
        confirmResolve = resolve
        const modal = document.getElementById('confirm-modal')
        document.getElementById('confirm-title').textContent = tr(title)
        document.getElementById('confirm-message').textContent = tr(message)
        modal.classList.remove('hidden')
    })
}

function initConfirmModal() {
    document.getElementById('confirm-cancel').addEventListener('click', () => {
        document.getElementById('confirm-modal').classList.add('hidden')
        if (confirmResolve) { confirmResolve(false); confirmResolve = null }
    })
    document.getElementById('confirm-ok').addEventListener('click', () => {
        document.getElementById('confirm-modal').classList.add('hidden')
        if (confirmResolve) { confirmResolve(true); confirmResolve = null }
    })
}

// ===================== NAVIGATION =====================

function navigateTo(page, collectionId) {
    state.prevPage = state.currentPage
    state.currentPage = page

    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('nav-active'))
    const navMap = { home: 'nav-home', imported: 'nav-imported', about: 'nav-about' }
    const navEl = document.getElementById(navMap[page])
    if (navEl) navEl.classList.add('nav-active')

    const pageTitles = { home: '合集', imported: '已导入的游戏', about: '关于' }
    const pageTitle = document.getElementById('page-title')
    if (pageTitle && pageTitles[page]) pageTitle.textContent = tr(pageTitles[page])

    document.getElementById('collection-grid').classList.add('hidden')
    document.getElementById('game-grid').classList.add('hidden')
    document.getElementById('player-container').classList.add('hidden')
    document.getElementById('about-page').classList.add('hidden')
    document.getElementById('search-bar').classList.add('hidden')
    closeAllModals()

    if (page === 'home') {
        renderCollections()
    } else if (page === 'imported') {
        showImportedGames()
    } else if (page === 'about') {
        showAboutPage()
    } else if (page === 'collection' && collectionId) {
        showGrid(collectionId)
    } else if (page === 'player') {
        // player already showing, don't re-hide
    } else {
        renderCollections()
    }
}

function showPage(page) {
    document.getElementById('collection-grid').classList.add('hidden')
    document.getElementById('game-grid').classList.add('hidden')
    document.getElementById('player-container').classList.add('hidden')
    document.getElementById('about-page').classList.add('hidden')
    document.getElementById(page).classList.remove('hidden')
}

async function openExternalUrl(url) {
    try {
        if (tauri && tauri.opener && tauri.opener.openUrl) {
            await tauri.opener.openUrl(url)
        } else {
            await invokeTauri('open_url', { url: url })
        }
    } catch (err) {
        console.error('打开链接失败:', err)
        window.open(url, '_blank')
    }
}

// ===================== SIDEBAR =====================

function initSidebar() {
    document.getElementById('nav-home').addEventListener('click', () => navigateTo('home'))
    document.getElementById('nav-imported').addEventListener('click', () => navigateTo('imported'))
    document.getElementById('nav-about').addEventListener('click', () => navigateTo('about'))

    const resources = getResources()
    const list = document.getElementById('sidebar-resources-list')
    list.innerHTML = ''
    for (const r of resources) {
        const li = document.createElement('li')
        li.innerHTML = `<span class="sidebar-resource-icon">${svgIcon('external')}</span><span class="sidebar-resource-name">${escHtml(tr(r.name))}</span>`
        li.addEventListener('click', () => openExternalUrl(r.url))
        list.appendChild(li)
    }
}

// ===================== COLLECTIONS =====================

function renderCollections() {
    cleanupOverlays()
    destroyRuffle()
    showPage('collection-grid')

    const cfg = getAppConfig()
    const pageTitle = document.getElementById('page-title')
    if (pageTitle && state.currentPage === 'home') {
        const configured = cfg.home.title || ''
        pageTitle.textContent = (!configured || configured === '我的 Flash 收藏') ? tr('我的 Flash 收藏') : configured
    }

    const grid = document.getElementById('collection-grid')
    grid.innerHTML = ''
    const allCols = getAllCollections()
    if (allCols.length === 0) {
        grid.innerHTML = `
            <div class="empty-state onboarding">
                <div class="empty-icon">${svgIcon('grid', 'icon icon-xl')}</div>
                <h3>还没有合集</h3>
                <p class="onboarding-lead">FlashLite 不内置任何 SWF 内容。先导入你自己的收藏，或载入一份合集清单。</p>
                <div class="onboarding-steps">
                    <div class="onboarding-step"><span class="step-index">1</span><div><strong>导入 SWF</strong><p>拖拽或选择文件，支持多选</p></div></div>
                    <div class="onboarding-step"><span class="step-index">2</span><div><strong>按 SHA256 下载</strong><p>从公共存档站按哈希获取</p></div></div>
                    <div class="onboarding-step"><span class="step-index">3</span><div><strong>自动建立合集</strong><p>可随时重命名、归类</p></div></div>
                </div>
                <div class="onboarding-actions">
                    <button id="onboard-import" class="btn-primary">导入 SWF</button>
                    <button id="onboard-import-list" class="btn-outline">导入合集清单</button>
                </div>
            </div>`
        document.getElementById('onboard-import').onclick = () => openImportModal('drop')
        document.getElementById('onboard-import-list').onclick = () => openImportModal('list')
        translateDom(grid)
        return
    }

    for (const col of allCols) {
        const card = document.createElement('div')
        card.className = 'collection-card'
        if (col.gamesUrl || col.games) {
            card.onclick = () => navigateTo('collection', col.id)
        } else {
            card.className += ' collection-card--coming'
        }
        const isCustom = col.isCustom
        card.innerHTML = `
            <div class="collection-icon" style="background:${col.color}22;color:${col.color}">${svgIcon(iconFromValue(col.icon), 'icon icon-lg')}</div>
            <h3>${escHtml(col.name)}</h3>
            <div class="collection-name-en">${escHtml(col.nameEn || '')}</div>
            <p class="collection-desc">${escHtml(col.description)}</p>
            <span class="collection-count" style="background:${col.color}1a;color:${col.color}">
                ${col.gameCount > 0 ? tr('{n} 款游戏', { n: col.gameCount }) : (isCustom ? tr('0 款游戏') : tr('即将到来'))}
            </span>
            ${isCustom ? '<button class="collection-delete-btn" title="删除合集">' + svgIcon('trash') + '</button>' : ''}
        `
        if (isCustom) {
            card.querySelector('.collection-delete-btn').onclick = async (e) => {
                e.stopPropagation()
                if (await showConfirm('删除合集', tr('确定删除合集「{name}」？其中的游戏文件不会被删除。', { name: col.name }))) {
                    deleteCustomCollection(col.id)
                    renderCollections()
                    showToast(tr('已删除合集「{name}」', { name: col.name }), 'info')
                }
            }
        }
        grid.appendChild(card)
    }
    translateDom(grid)
}

// ===================== GAME GRID =====================

async function showGrid(collectionId) {
    cleanupOverlays()
    state.currentCollectionId = collectionId
    const allCols = getAllCollections()
    const col = allCols.find(c => c.id === collectionId)
    if (!col) { navigateTo('home'); return }

    hideSection('collection-grid')
    showSection('game-grid')
    hideSection('player-container')
    closeAllModals()
    if (state.ruffleInstance) state.ruffleInstance.pause()

    document.getElementById('game-header-title').textContent = col.name
    document.getElementById('game-header-sub').textContent = col.description

    const searchBar = document.getElementById('search-bar')
    searchBar.classList.remove('hidden')
    searchBar.querySelector('#search-input').value = ''
    searchBar.querySelector('#search-input').placeholder = tr('搜索 {name} 中的游戏...', { name: col.name })

    const grid = document.getElementById('game-cards')
    grid.innerHTML = '<div class="loading">' + tr('加载中...') + '</div>'

    if (col.isCustom && col.games) {
        state.currentGames = col.games
        renderGameCards(col.games, '')
        return
    }

    const base = col.gamesUrl.substring(0, col.gamesUrl.lastIndexOf('/') + 1)
    try {
        const res = await fetch(col.gamesUrl)
        if (!res.ok) throw new Error('HTTP ' + res.status)
        let builtinGames = await res.json()
        builtinGames = builtinGames.map(g => ({ ...g, localFile: base + g.localFile, _builtin: true }))
        loadImportedGames()
        const colImported = state.importedGames.filter(g => g.collectionId === collectionId)
        state.currentGames = [...builtinGames, ...colImported]
        renderGameCards(state.currentGames, '')
    } catch (e) {
        grid.innerHTML = '<div class="empty-state"><div class="empty-icon">' + svgIcon('alert', 'icon icon-xl') + '</div><h3>' + tr('加载失败') + '</h3><p>' + escHtml(e.message) + '</p></div>'
        const btn = document.createElement('button')
        btn.className = 'btn-primary'
        btn.textContent = tr('返回首页')
        btn.addEventListener('click', () => navigateTo('home'))
        grid.querySelector('.empty-state').appendChild(btn)
    }
}

function showImportedGames() {
    cleanupOverlays()
    hideSection('collection-grid')
    showSection('game-grid')
    hideSection('player-container')
    closeAllModals()

    document.getElementById('game-header-title').textContent = tr('已导入的游戏')
    document.getElementById('game-header-sub').textContent = tr('通过本地导入或下载的游戏，包含所有合集标记')
    const pageTitle = document.getElementById('page-title')
    if (pageTitle) pageTitle.textContent = tr('已导入的游戏')

    const searchBar = document.getElementById('search-bar')
    searchBar.classList.remove('hidden')
    searchBar.querySelector('#search-input').value = ''
    searchBar.querySelector('#search-input').placeholder = tr('搜索已导入游戏...')

    loadImportedGames()
    state.currentGames = state.importedGames
    state.currentCollectionId = '_imports'
    renderGameCards(state.importedGames, '')
}

function renderGameCards(games, base) {
    const grid = document.getElementById('game-cards')
    if (games.length === 0) {
        grid.innerHTML = '<div class="empty-state"><div class="empty-icon">' + svgIcon('download', 'icon icon-xl') + '</div><h3>' + tr('暂无游戏') + '</h3><p>' + tr('点击右上角「+ 导入」按钮添加游戏') + '</p></div>'
        return
    }
    const isImportView = state.currentCollectionId === '_imports'
    const isCustomCol = state.currentCollectionId && getCustomCollections().find(c => c.id === state.currentCollectionId)
    grid.innerHTML = ''
    for (const game of games) {
        const card = document.createElement('div')
        card.className = 'game-card'
        const isBuiltin = game._builtin
        const canEdit = true
        if (isBuiltin) card.classList.add('game-card--builtin')

        card.onclick = (e) => {
            const t = e.target
            if (t.classList.contains('game-delete-btn') || t.classList.contains('game-edit-btn')) return
            playGame(game, base)
        }

        const metaParts = [game.size || '?']
        if (game.year) metaParts.push(String(game.year))
        if (game.swfWidth > 0 && game.swfHeight > 0) metaParts.push(game.swfWidth + '×' + game.swfHeight)
        let metaHtml = metaParts.map(m => '<span>' + escHtml(m) + '</span>').join('')
        metaHtml += '<span>' + escHtml(game.source || '未知') + '</span>'
        if (game.swfVersion > 0) metaHtml += '<span>v' + game.swfVersion + '</span>'

        const badgeText = isBuiltin ? '内置' : (isCustomCol ? '自定义' : '导入')
        const badgeColor = isBuiltin ? '#71717a' : (game.color || '#6c5ce7')
        const badgeStyle = 'background:' + badgeColor + '1a;color:' + badgeColor

        const thumbImg = game.thumb ? thumbUrl(game.thumb) : null
        const topContent = thumbImg
            ? `<img class="card-thumb" src="${thumbImg}" alt="" loading="lazy">`
            : `<div class="card-icon" style="background:${game.color || '#6c5ce7'}22;color:${game.color || '#6c5ce7'}">${colIcon(game.category)}</div>`

        card.innerHTML = `
            <div class="card-top">
                ${topContent}
                <span class="card-badge" style="${badgeStyle}">${badgeText}</span>
            </div>
            <h3>${escHtml(game.name)}</h3>
            <div class="card-name-en">${escHtml(game.nameEn || '')}</div>
            <div class="card-desc">${escHtml(game.description || '')}</div>
            <div class="card-meta">${metaHtml}</div>
            <div class="card-actions">
                ${canEdit ? '<button class="game-edit-btn" title="编辑卡片信息">' + svgIcon('pencil') + '</button>' : ''}
                ${canEdit && !isBuiltin && !isCustomCol ? '<button class="game-delete-btn" title="删除">' + svgIcon('trash') + '</button>' : ''}
                ${canEdit && !isBuiltin && isCustomCol ? '<button class="game-delete-btn" title="从合集移除">' + svgIcon('x') + '</button>' : ''}
            </div>
        `

        if (canEdit) {
            card.querySelector('.game-edit-btn').onclick = (e) => {
                e.stopPropagation()
                openEditGameModal(game)
            }
            const deleteBtn = card.querySelector('.game-delete-btn')
            if (deleteBtn) {
                deleteBtn.onclick = async (e) => {
                    e.stopPropagation()
                    if (isCustomCol) {
                        if (await showConfirm('移除游戏', tr('确定从合集移除「{name}」？', { name: game.name }))) {
                            const col = getCustomCollections().find(c => c.id === state.currentCollectionId)
                            if (col) {
                                const updated = col.games.filter(g => g.id !== game.id)
                                updateCustomCollectionGames(state.currentCollectionId, updated)
                                state.currentGames = updated
                                renderGameCards(updated, base)
                                showToast('已从合集移除', 'info')
                            }
                        }
                    } else {
                        if (await showConfirm('删除游戏', tr('确定删除「{name}」？若没有其他合集引用，会同时删除 SWF 文件。', { name: game.name }))) {
                            const sharedByCollection = getCustomCollections().some(c =>
                                (c.games || []).some(g => g.localFile === game.localFile && g.id !== game.id))
                            const sharedByImport = getImportedGames().some(g => g.localFile === game.localFile && g.id !== game.id)
                            const stillUsed = sharedByCollection || sharedByImport
                            if (!stillUsed && tauri && game.localFile) {
                                try {
                                    await tauri.core.invoke('delete_swf_file', {
                                        collectionId: '_imports',
                                        localFile: game.localFile,
                                    })
                                } catch (err) {
                                    console.warn('删除SWF文件失败:', err)
                                }
                            }
                            const imported = state.importedGames.filter(g => g.id !== game.id)
                            saveImportedGames(imported)
                            state.importedGames = imported
                            state.currentGames = imported
                            renderGameCards(imported, base)
                            showToast(stillUsed ? '已移除条目，文件仍被其他合集使用' : '已删除游戏和文件', 'success')
                        }
                    }
                }
            }
        }
        grid.appendChild(card)
    }
    translateDom(grid)
    ensureThumbnails(games)
}

function filterGames() {
    const q = document.getElementById('search-input').value.trim().toLowerCase()
    if (!q) {
        renderGameCards(state.currentGames, '')
        return
    }
    const filtered = state.currentGames.filter(g =>
        g.name.toLowerCase().includes(q) ||
        (g.nameEn && g.nameEn.toLowerCase().includes(q)) ||
        (g.category && g.category.toLowerCase().includes(q)) ||
        (g.description && g.description.toLowerCase().includes(q))
    )
    renderGameCards(filtered, '')
}

// ===================== PLAYER =====================

async function playGame(game, baseUrl) {
    if (game.id === '__museum__') { startMuseum(baseUrl); return }

    // 先确认 SWF 文件存在，避免进入播放页后只看到 Ruffle 报错。
    if (tauri && game.localFile) {
        const collectionId = game.collectionId || state.currentCollectionId
        try {
            await tauri.core.invoke('resolve_swf_path', { collectionId, localFile: game.localFile })
        } catch (_) {
            showToast('找不到该游戏的 SWF 文件，请先在「导入」中导入同名文件，或按 SHA256 下载后重试', 'error', 8000)
            return
        }

        // 导入文件额外校验 SWF 头：宽高为 0 基本就是损坏或空壳文件，直接拦住。
        if (game.localFile.startsWith('_imports/')) {
            try {
                const info = await tauri.core.invoke('parse_swf_header', {
                    filename: game.localFile.slice('_imports/'.length),
                })
                if (!info || !info.width || !info.height) {
                    showToast('SWF 文件无效或已损坏，无法播放', 'error', 7000)
                    return
                }
            } catch (_) {
                showToast('SWF 文件无效或已损坏，无法播放', 'error', 7000)
                return
            }
        }
    }

    cleanupOverlays()
    state.currentGame = game
    state.currentBaseUrl = baseUrl
    if (game.collectionId && !state.currentCollectionId) {
        state.currentCollectionId = game.collectionId
    }
    hideSection('game-grid')
    hideSection('collection-grid')
    showSection('player-container')
    closeAllModals()
    document.getElementById('museum-ui').classList.add('hidden')
    document.getElementById('game-title-display').textContent = game.name
    state.showingError = false

    state.currentGameControls = game.controls || ''
    const ctrlBtn = document.getElementById('btn-controls')
    ctrlBtn.classList.toggle('hidden', !state.currentGameControls)
    document.getElementById('btn-fp').classList.toggle('hidden', !state.fpAvailable)
    document.getElementById('btn-fullscreen').classList.remove('hidden')

    const wrapper = document.querySelector('.ruffle-wrapper')

    const gameWidth = game.swfWidth || 800
    const gameHeight = game.swfHeight || 600
    const gameAspect = gameWidth / gameHeight

    const containerRect = document.querySelector('.player-container').getBoundingClientRect()
    const toolbarHeight = 60
    const padding = 40
    const availableWidth = containerRect.width - padding
    const availableHeight = containerRect.height - toolbarHeight - padding

    let finalWidth, finalHeight
    const containerAspect = availableWidth / availableHeight

    if (gameAspect > containerAspect) {
        finalWidth = availableWidth
        finalHeight = availableWidth / gameAspect
    } else {
        finalHeight = availableHeight
        finalWidth = availableHeight * gameAspect
    }

    wrapper.style.width = finalWidth + 'px'
    wrapper.style.height = finalHeight + 'px'

    const player = getPlayer(game.id)
    state.playToken = (state.playToken || 0) + 1
    const loadToken = state.playToken
    state.ruffleLoaded = false

    player.removeEventListener('error', onRuffleError)
    player.removeEventListener('loadeddata', onRuffleLoaded)
    player.addEventListener('error', onRuffleError)
    player.addEventListener('loadeddata', onRuffleLoaded)
    player.load(swfProtocolUrl(game.localFile) || (baseUrl + game.localFile))
}

function getPlayer(gameId) {
    if (!state.ruffleInstance) {
        const c = document.getElementById('ruffle-container')
        state.ruffleInstance = window.RufflePlayer.newest().createPlayer()
        state.ruffleInstance.style.width = '100%'
        state.ruffleInstance.style.height = '100%'
        c.appendChild(state.ruffleInstance)
    }
    Object.assign(window.RufflePlayer.config, RUFFLE_BASE_CONFIG)
    const cfg = getRuffleConfigForGame(gameId)
    if (cfg) Object.assign(window.RufflePlayer.config, cfg)
    return state.ruffleInstance
}

function destroyRuffle() {
    if (state.ruffleInstance) {
        try { state.ruffleInstance.pause(); state.ruffleInstance.remove() } catch (_) { }
        state.ruffleInstance = null
        document.getElementById('ruffle-container').innerHTML = ''
    }
}

function cleanupOverlays() {
    ;['game-error-overlay', 'control-panel'].forEach(id => document.getElementById(id)?.remove())
}

function showGridFromPlayer() {
    cleanupOverlays()
    destroyRuffle()
    const wrapper = document.querySelector('.ruffle-wrapper')
    if (wrapper) {
        wrapper.style.width = ''
        wrapper.style.height = ''
    }
    if (state.currentCollectionId === '_imports') {
        navigateTo('imported')
    } else if (state.currentCollectionId) {
        navigateTo('collection', state.currentCollectionId)
    } else {
        navigateTo('home')
    }
}

async function launchFlashPlayer() {
    const game = state.currentGame
    const col = state.currentCollectionId
    if (!game || !col) { showToast('无法确定当前游戏路径', 'error'); return }
    if (!tauri) { showToast('Flash Player 启动仅限桌面应用', 'error'); return }
    try {
        const swfPath = await tauri.core.invoke('resolve_swf_path', {
            collectionId: col,
            localFile: game.localFile,
        })
        const msg = await tauri.core.invoke('open_with_fp', { swfPath })
        showToast(msg, 'success')
    } catch (err) {
        showToast('启动失败: ' + err, 'error', 6000)
    }
}

function showGameErrorOverlay() {
    if (state.showingError) return
    state.showingError = true
    const wrapper = document.querySelector('.ruffle-wrapper')
    const old = document.getElementById('game-error-overlay')
    if (old) old.remove()
    const overlay = document.createElement('div')
    overlay.id = 'game-error-overlay'
    overlay.className = 'game-error-overlay'
    if (state.fpAvailable) {
        overlay.innerHTML = `
        <div class="error-icon">${svgIcon('alert', 'icon icon-xl')}</div>
        <h3>这个 SWF 无法加载</h3>
        <p>可能是文件损坏、格式不受支持，或该作品暂不兼容 Ruffle。<br>可改用本地 Flash Player 播放器再试。</p>
        <button id="btn-fp-error" class="btn-primary" style="margin-top:16px">${svgIcon('monitor')}用 Flash Player 打开</button>
    `
    } else {
        overlay.innerHTML = `
        <div class="error-icon">${svgIcon('alert', 'icon icon-xl')}</div>
        <h3>这个 SWF 无法加载</h3>
        <p>可能是文件损坏、格式不受支持，或该作品暂不兼容 Ruffle。<br>请确认文件能被 Flash 播放器打开，或换一个版本的 SWF。</p>
    `
    }
    wrapper.appendChild(overlay)
    const fpBtn = document.getElementById('btn-fp-error')
    if (fpBtn) fpBtn.onclick = launchFlashPlayer
}

function scheduleLoadCheck(token) {
    setTimeout(() => {
        if (token !== state.playToken || state.showingError) return
        const player = document.querySelector('ruffle-player')
        const shadowText = player && player.shadowRoot ? (player.shadowRoot.innerText || '') : ''
        if (/无法解析|出了些问题|not a valid SWF/i.test(shadowText)) showGameErrorOverlay()
    }, 8000)
}

function onRuffleError(e) {
    showGameErrorOverlay()
}

function onRuffleLoaded() {
    state.ruffleLoaded = true
    const old = document.getElementById('game-error-overlay')
    if (old) old.remove()
    state.showingError = false
}

function showControls() {
    const wrapper = document.querySelector('.ruffle-wrapper')
    const old = document.getElementById('control-panel')
    if (old) { old.remove(); return }
    const panel = document.createElement('div')
    panel.id = 'control-panel'
    panel.className = 'control-panel'
    panel.innerHTML = `
        <div class="control-panel-content">
            <h3>${svgIcon('gamepad')}操作说明</h3>
            <p>${state.currentGameControls.replace(/\|/g, '<br>')}</p>
            <button class="control-close">知道了</button>
        </div>
    `
    panel.querySelector('.control-close').onclick = () => panel.remove()
    wrapper.appendChild(panel)
}

function toggleFullscreen() {
    const container = document.getElementById('player-container')
    if (!document.fullscreenElement) {
        container.requestFullscreen().catch(() => { })
    } else {
        document.exitFullscreen().catch(() => { })
    }
}

function handleFullscreenChange() {
    const wrapper = document.querySelector('.ruffle-wrapper')
    if (!wrapper || !state.currentGame) return

    const gameWidth = state.currentGame.swfWidth || 800
    const gameHeight = state.currentGame.swfHeight || 600
    const gameAspect = gameWidth / gameHeight

    if (document.fullscreenElement) {
        const screenWidth = window.screen.width
        const screenHeight = window.screen.height
        let finalWidth, finalHeight
        if (gameAspect > screenWidth / screenHeight) {
            finalWidth = screenWidth
            finalHeight = screenWidth / gameAspect
        } else {
            finalHeight = screenHeight
            finalWidth = screenHeight * gameAspect
        }
        wrapper.style.width = finalWidth + 'px'
        wrapper.style.height = finalHeight + 'px'
    } else {
        const containerRect = document.querySelector('.player-container').getBoundingClientRect()
        const toolbarHeight = 60
        const padding = 40
        const availableWidth = containerRect.width - padding
        const availableHeight = containerRect.height - toolbarHeight - padding

        let finalWidth, finalHeight
        const containerAspect = availableWidth / availableHeight

        if (gameAspect > containerAspect) {
            finalWidth = availableWidth
            finalHeight = availableWidth / gameAspect
        } else {
            finalHeight = availableHeight
            finalWidth = availableHeight * gameAspect
        }

        wrapper.style.width = finalWidth + 'px'
        wrapper.style.height = finalHeight + 'px'
    }
}

// ===================== MUSEUM =====================

function startMuseum(baseUrl) {
    const scenes = getMuseumScenes()
    if (!scenes || scenes.length === 0) {
        showToast('场景导览暂无数据，可在 app-config.json 中配置 museum 场景', 'info', 6000)
        return
    }
    cleanupOverlays()
    state.museumBaseUrl = baseUrl
    state.currentMuseumIndex = 0
    state.currentGame = null
    hideSection('game-grid')
    showSection('player-container')
    closeAllModals()
    document.getElementById('museum-ui').classList.remove('hidden')
    document.getElementById('game-title-display').textContent = '场景导览'
    document.getElementById('museum-nav').classList.remove('hidden')
    document.getElementById('btn-fp').classList.add('hidden')
    document.getElementById('btn-fullscreen').classList.add('hidden')
    enterMuseumScene(0)
}

function enterMuseumScene(idx) {
    const scenes = getMuseumScenes()
    const scene = scenes[idx]
    if (!scene) return
    state.currentMuseumIndex = idx
    document.getElementById('museum-scene-name').textContent = scene.name
    document.getElementById('museum-scene-name-en').textContent = scene.nameEn
    document.getElementById('museum-scene-desc').textContent = scene.desc
    document.getElementById('museum-counter').textContent = (idx + 1) + ' / ' + scenes.length
    document.getElementById('museum-prev-btn').style.visibility = idx === 0 ? 'hidden' : 'visible'
    document.getElementById('museum-next-btn').style.visibility = idx === scenes.length - 1 ? 'hidden' : 'visible'
    const player = getPlayer()
player.removeEventListener('error', onRuffleError)
    player.removeEventListener('loadeddata', onRuffleLoaded)
    player.addEventListener('error', onRuffleError)
    player.addEventListener('loadeddata', onRuffleLoaded)
    player.load(swfProtocolUrl(state.museumBaseUrl + 'games/' + scene.file) || (state.museumBaseUrl + 'games/' + scene.file))
}

function nextMuseumScene() {
    const scenes = getMuseumScenes()
    if (state.currentMuseumIndex < scenes.length - 1) enterMuseumScene(state.currentMuseumIndex + 1)
}
function prevMuseumScene() {
    if (state.currentMuseumIndex > 0) enterMuseumScene(state.currentMuseumIndex - 1)
}
function exitMuseum() {
    document.getElementById('museum-ui').classList.add('hidden')
    if (state.currentCollectionId) navigateTo('collection', state.currentCollectionId)
}

// ===================== SAVE MANAGEMENT =====================

function isSolData(str) {
    try {
        const raw = atob(str)
        return raw.charCodeAt(0) === 0 && raw.charCodeAt(1) === 191 && raw.slice(6, 10) === 'TCSO'
    } catch (_) { return false }
}

function scanSaves() {
    const saves = []
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        const val = localStorage.getItem(key)
        if (val && isSolData(val)) saves.push({ key, size: ((val.length * 3 / 4) | 0) })
    }
    return saves
}

function renderSaveList() {
    const list = document.getElementById('save-list')
    const saves = scanSaves()
    if (saves.length === 0) { list.innerHTML = '<p class="save-empty">暂无存档数据</p>'; return }
    list.innerHTML = saves.map(s => `
        <div class="save-item">
            <div class="save-item-info">
                <div class="save-item-name">${escHtml(s.key)}</div>
                <div class="save-item-meta">${s.size} 字节</div>
            </div>
            <button class="save-item-delete" data-key="${escHtml(s.key)}">删除</button>
        </div>
    `).join('')
    list.querySelectorAll('.save-item-delete').forEach(b => { b.onclick = () => deleteSave(b.dataset.key) })
}

function openSaveManager() { openModal('save-modal'); renderSaveList() }
function closeSaveManager() { closeModal('save-modal') }

async function deleteSave(key) {
    if (await showConfirm('删除存档', '确定删除存档「' + key + '」？')) { localStorage.removeItem(key); renderSaveList() }
}

function backupAllSaves() {
    const saves = scanSaves()
    if (saves.length === 0) { showToast('没有存档可备份', 'info'); return }
    const entries = saves.map(s => ({
        name: s.key.replace(/[\\/:*?"<>|]/g, '_') + '.sol',
        data: localStorage.getItem(s.key)
    }))
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' })
    downloadBlob(blob, 'saves_backup.json')
    showToast(tr('已备份 {n} 个存档', { n: saves.length }), 'success')
}

async function restoreSaves(file) {
    try {
        const text = await file.text()
        const entries = JSON.parse(text)
        if (!Array.isArray(entries)) {
            showToast('无效的备份文件格式', 'error')
            return
        }
        let restored = 0
        for (const entry of entries) {
            if (entry.name && entry.data) {
                const key = entry.name.replace('.sol', '')
                localStorage.setItem(key, entry.data)
                restored++
            }
        }
        renderSaveList()
        showToast(tr('已恢复 {n} 个存档', { n: restored }), 'success')
    } catch (e) {
        showToast('恢复失败: ' + e, 'error')
    }
}

function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = name; a.click()
    URL.revokeObjectURL(url)
}

function openModal(id) { document.getElementById(id).classList.remove('hidden') }
function closeModal(id) { document.getElementById(id).classList.add('hidden') }
function closeAllModals() {
    ;['save-modal', 'import-modal', 'new-collection-modal', 'edit-game-modal'].forEach(id => closeModal(id))
}
function showSection(id) { document.getElementById(id).classList.remove('hidden') }
function hideSection(id) { document.getElementById(id).classList.add('hidden') }

// ===================== NEW COLLECTION =====================

let selectedIcon = 'folder'
let selectedColor = '#6c5ce7'

function openNewCollectionModal() {
    openModal('new-collection-modal')
    document.getElementById('new-col-name').value = ''
    selectedIcon = 'folder'
    selectedColor = '#6c5ce7'
    document.querySelectorAll('.icon-option').forEach(btn => {
        btn.classList.toggle('selected', btn.dataset.icon === selectedIcon)
    })
    document.querySelectorAll('.color-option').forEach(btn => {
        btn.classList.toggle('selected', btn.dataset.color === selectedColor)
    })
}

function closeNewCollectionModal() {
    closeModal('new-collection-modal')
}

function createNewCollection() {
    const name = document.getElementById('new-col-name').value.trim()
    if (!name) { showToast('请输入合集名称', 'error'); return }

    const newCol = createCustomCollection(name, selectedIcon, selectedColor)
    closeNewCollectionModal()
    initImportDestSelectors()
    navigateTo('home')
    showToast(tr('合集「{name}」已创建！可以通过「+ 导入」添加游戏', { name }), 'success')
}

// ===================== ABOUT PAGE =====================

function showAboutPage() {
    hideSection('collection-grid')
    hideSection('game-grid')
    hideSection('player-container')
    document.getElementById('search-bar').classList.add('hidden')
    const about = document.getElementById('about-page')
    about.classList.remove('hidden')

    const resources = getResources()
    const list = document.getElementById('about-resources-list')
    list.innerHTML = ''
    for (const r of resources) {
        const li = document.createElement('li')
        li.innerHTML = `<span class="about-resource-icon">${svgIcon('external')}</span><div class="about-resource-info"><strong>${escHtml(tr(r.name))}</strong><small>${escHtml(tr(r.description))}</small></div>`
        li.addEventListener('click', () => openExternalUrl(r.url))
        list.appendChild(li)
    }
}

// ===================== IMPORT / DOWNLOAD =====================

function initImportDestSelectors() {
    const importSelect = document.getElementById('import-dest-select')
    const downloadSelect = document.getElementById('download-dest-select')

    const options = ['<option value="_imports">' + tr('独立导入目录') + '</option>']
    for (const col of getAllCollections()) {
        if (col.isCustom) {
            options.push('<option value="' + col.id + '">' + escHtml(col.name) + '</option>')
        } else if (col.gamesUrl) {
            options.push('<option value="' + col.id + '">' + escHtml(col.name) + '</option>')
        }
    }
    importSelect.innerHTML = options.join('')
    downloadSelect.innerHTML = options.join('')
}

function getImportDir() { return '_imports' }

// ===================== COLLECTION LIST (JSON) =====================

function selectImportTab(name) {
    document.querySelectorAll('.import-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name))
    document.querySelectorAll('.import-tab-content').forEach(c => c.classList.add('hidden'))
    const panel = document.getElementById('import-tab-' + name)
    if (panel) panel.classList.remove('hidden')
}

function openImportModal(tab) {
    openModal('import-modal')
    document.getElementById('import-results').classList.add('hidden')
    document.getElementById('download-status').classList.add('hidden')
    document.getElementById('btn-play-imported')?.classList.add('hidden')
    document.getElementById('btn-play-downloaded')?.classList.add('hidden')
    initImportDestSelectors()
    if (state.currentCollectionId && state.currentCollectionId !== '_imports') {
        document.getElementById('import-dest-select').value = state.currentCollectionId
        document.getElementById('download-dest-select').value = state.currentCollectionId
    }
    selectImportTab(tab || 'drop')
}

function normalizeLocalFile(rawFile, sha256) {
    const file = typeof rawFile === 'string' ? rawFile.replace(/\\/g, '/') : ''
    if (file.startsWith('_imports/')) return file
    const base = file.split('/').pop()
    if (base && /\.swf$/i.test(base)) return '_imports/' + base
    if (typeof sha256 === 'string' && /^[a-f0-9]{64}$/i.test(sha256)) {
        return '_imports/' + sha256.slice(0, 16).toLowerCase() + '.swf'
    }
    return ''
}

async function importCollectionListFile(file) {
    let data
    try {
        data = JSON.parse(await file.text())
    } catch (_) {
        showToast('清单不是有效的 JSON 文件', 'error')
        return
    }

    const rawCols = Array.isArray(data) ? data : (Array.isArray(data.collections) ? data.collections : [data])
    if (!rawCols.length) { showToast('清单里没有合集', 'error'); return }

    const custom = getCustomCollections()
    let colCount = 0
    let gameCount = 0
    let skipped = 0

    for (const rc of rawCols) {
        if (!rc || typeof rc.name !== 'string' || !rc.name.trim()) { skipped++; continue }
        const col = {
            id: 'custom_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
            name: rc.name.trim(),
            nameEn: typeof rc.nameEn === 'string' ? rc.nameEn : '',
            description: typeof rc.description === 'string' ? rc.description : '从合集清单导入',
            icon: typeof rc.icon === 'string' && rc.icon ? rc.icon : 'folder',
            color: typeof rc.color === 'string' ? rc.color : '#6c5ce7',
            gameCount: 0,
            gamesUrl: null,
            games: [],
            isCustom: true,
        }
        const games = Array.isArray(rc.games) ? rc.games : []
        for (const rg of games) {
            if (!rg || typeof rg.name !== 'string' || !rg.name.trim()) { skipped++; continue }
            const localFile = normalizeLocalFile(rg.file || rg.localFile, rg.sha256)
            if (!localFile) { skipped++; continue }
            col.games.push({
                id: 'imported_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9),
                name: rg.name.trim(),
                nameEn: typeof rg.nameEn === 'string' ? rg.nameEn : '',
                description: typeof rg.description === 'string' ? rg.description : '',
                category: typeof rg.category === 'string' ? rg.category : '休闲',
                localFile,
                size: typeof rg.size === 'string' ? rg.size : '',
                year: rg.year || 0,
                source: typeof rg.source === 'string' ? rg.source : '合集清单',
                sha256: typeof rg.sha256 === 'string' ? rg.sha256.toLowerCase() : '',
                color: typeof rg.color === 'string' ? rg.color : col.color,
                collectionId: col.id,
            })
            gameCount++
        }
        col.gameCount = col.games.length
        custom.push(col)
        colCount++
    }

    saveCustomCollections(custom)
    renderCollections()
    closeModal('import-modal')
    const skipText = skipped ? `，跳过 ${skipped} 条` : ''
    showToast(`已导入 ${colCount} 个合集、${gameCount} 个条目${skipText}`, 'success', 6000)
}

function exportCollections() {
    const cols = getCustomCollections()
    if (!cols.length) { showToast('还没有可导出的合集', 'info'); return }

    const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        collections: cols.map(c => ({
            name: c.name,
            description: c.description,
            icon: c.icon,
            color: c.color,
            games: (c.games || []).map(g => ({
                name: g.name,
                file: g.localFile,
                sha256: g.sha256 || '',
                description: g.description || '',
                category: g.category || '',
                year: g.year || undefined,
                source: g.source || '',
                size: g.size || '',
            })),
        })),
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    downloadBlob(blob, 'flashlite-collections.json')
    showToast(tr('已导出 {n} 个合集', { n: cols.length }), 'success')
}

async function handleFileDrop(files) {
    const results = document.getElementById('import-results')
    const list = document.getElementById('results-list')
    const playBtn = document.getElementById('btn-play-imported')
    results.classList.remove('hidden')
    playBtn.classList.add('hidden')
    list.innerHTML = ''

    const swfFiles = Array.from(files).filter(f => f.name.endsWith('.swf'))
    if (swfFiles.length === 0) {
        list.innerHTML = '<div class="result-item error"><span class="result-icon">' + svgIcon('alert') + '</span> 没有有效的 .swf 文件</div>'
        return
    }

    const destSelect = document.getElementById('import-dest-select')
    const selectedDest = destSelect ? destSelect.value : '_imports'
    const importDir = getImportDir()

    let successCount = 0

    for (const file of swfFiles) {
        const item = document.createElement('div')
        item.className = 'result-item'
        item.innerHTML = '<span class="result-icon">' + svgIcon('loader') + '</span> ' + escHtml(file.name) + ' (' + (file.size / 1024).toFixed(1) + ' KB)'
        list.appendChild(item)

        if (tauri) {
            try {
                const buf = await file.arrayBuffer()
                const bytes = new Uint8Array(buf)

                const result = await tauri.core.invoke('save_imported_swf', {
                    fileName: file.name,
                    data: Array.from(bytes),
                    importDir: importDir,
                    overwrite: false,
                })

                if (!result.success) {
                    if (result.already_exists) {
                        removeImportedGameByFilename(file.name)
                        const overwriteResult = await tauri.core.invoke('save_imported_swf', {
                            fileName: file.name,
                            data: Array.from(bytes),
                            importDir: importDir,
                            overwrite: true,
                        })
                        if (!overwriteResult.success) {
                            item.innerHTML = '<span class="result-icon">' + svgIcon('x') + '</span> ' + escHtml(file.name) + ' → ' + overwriteResult.message
                            item.className = 'result-item error'
                            continue
                        }
                        item.innerHTML = '<span class="result-icon">' + svgIcon('check') + '</span> ' + escHtml(file.name) + ' → 已覆盖导入'
                        item.className = 'result-item success'
                        successCount++
                        const sizeStr = (file.size / 1024).toFixed(1) + 'KB'
                        let header = null
                        try {
                            header = await tauri.core.invoke('parse_swf_header', { filename: file.name })
                        } catch (_) { }
                        const gameInfo = {
                            id: 'imported_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                            name: file.name.replace('.swf', ''),
                            nameEn: '',
                            description: '导入的游戏',
                            category: '休闲',
                            localFile: '_imports/' + file.name,
                            size: sizeStr,
                            swfVersion: header ? header.version : 0,
                            swfWidth: header ? header.width : 0,
                            swfHeight: header ? header.height : 0,
                            swfFrameCount: header ? header.frame_count : 0,
                            swfFrameRate: header ? header.frame_rate : 0,
                            source: '本地导入',
                            color: '#6c5ce7',
                            collectionId: selectedDest,
                        }
                        const customCol = getCustomCollections().find(c => c.id === selectedDest)
                        if (customCol) {
                            const updatedGames = [...(customCol.games || []), gameInfo]
                            updateCustomCollectionGames(selectedDest, updatedGames)
                        } else {
                            saveImportedGame(gameInfo)
                        }
                        state.lastImportedGame = gameInfo
                        continue
                    }
                    item.innerHTML = '<span class="result-icon">' + svgIcon('x') + '</span> ' + escHtml(file.name) + ' → ' + result.message
                    item.className = 'result-item error'
                    continue
                }

                if (!result.is_valid_swf) {
                    item.innerHTML = '<span class="result-icon">' + svgIcon('alert') + '</span> ' + escHtml(file.name) + ' → 文件已保存但签名无效'
                    item.className = 'result-item warning'
                    successCount++
                } else {
                    item.innerHTML = '<span class="result-icon">' + svgIcon('check') + '</span> ' + escHtml(file.name) + ' → 已保存'
                    item.className = 'result-item success'
                    successCount++
                }

                let header = null
                try {
                    header = await tauri.core.invoke('parse_swf_header', { filename: file.name })
                } catch (_) { }

                const sizeStr = (file.size / 1024).toFixed(1) + 'KB'
                const gameInfo = {
                    id: 'imported_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                    name: file.name.replace('.swf', ''),
                    nameEn: '',
                    description: '导入的游戏',
                    category: '休闲',
                    localFile: '_imports/' + file.name,
                    size: sizeStr,
                    swfVersion: header ? header.version : 0,
                    swfWidth: header ? header.width : 0,
                    swfHeight: header ? header.height : 0,
                    swfFrameCount: header ? header.frame_count : 0,
                    swfFrameRate: header ? header.frame_rate : 0,
                    source: '本地导入',
                    color: '#6c5ce7',
                    collectionId: selectedDest,
                }

                const customCol = getCustomCollections().find(c => c.id === selectedDest)
                if (customCol) {
                    const updatedGames = [...(customCol.games || []), gameInfo]
                    updateCustomCollectionGames(selectedDest, updatedGames)
                } else {
                    saveImportedGame(gameInfo)
                }
                state.lastImportedGame = gameInfo
            } catch (e) {
                item.innerHTML = '<span class="result-icon">' + svgIcon('x') + '</span> ' + escHtml(file.name) + ' → 保存失败: ' + e
                item.className = 'result-item error'
            }
        } else {
            item.innerHTML = '<span class="result-icon">' + svgIcon('check') + '</span> ' + escHtml(file.name) + ' (就绪 - 仅桌面端可保存)'
            item.className = 'result-item success'
            successCount++
        }
    }

    if (successCount > 0 && state.lastImportedGame && tauri) {
        playBtn.classList.remove('hidden')
    }

    if (successCount > 0) {
        showToast(tr('成功导入 {n} 个 SWF 文件', { n: successCount }), 'success')
        setTimeout(() => {
            loadImportedGames()
            if (selectedDest === '_imports') {
                if (state.currentCollectionId === '_imports' || !state.currentCollectionId) {
                    state.currentGames = state.importedGames
                    renderGameCards(state.importedGames, '')
                }
            } else {
                const allCols = getAllCollections()
                const col = allCols.find(c => c.id === selectedDest)
                if (col && col.isCustom) {
                    const updated = getCustomCollections().find(c => c.id === selectedDest)
                    if (updated) {
                        if (state.currentCollectionId === selectedDest) {
                            state.currentGames = updated.games || []
                            renderGameCards(updated.games || [], '')
                        }
                    }
                }
            }
            renderCollections()
        }, 500)
    }
}

async function startDownload() {
    const rawInput = document.getElementById('sha-input').value.trim()
    const sha = rawInput.toLowerCase()
    if (!/^[a-f0-9]{64}$/.test(sha)) { showDownloadStatus('请输入完整的 64 位 SHA256 哈希', false); return }

    const status = document.getElementById('download-status')
    const playBtn = document.getElementById('btn-play-downloaded')
    const progress = document.getElementById('download-progress')
    const bar = progress ? progress.querySelector('.download-progress-bar') : null
    const nameInput = (document.getElementById('download-name')?.value || '').trim()
    status.className = 'download-status'
    status.textContent = '下载中...'
    status.classList.remove('hidden')
    playBtn.classList.add('hidden')
    if (progress && bar) { progress.classList.remove('hidden'); bar.style.width = '0%' }

    const destSelect = document.getElementById('download-dest-select')
    const selectedDest = destSelect.value
    const importDir = getImportDir()

    if (tauri) {
        try {
            const result = await tauri.core.invoke('download_swf', { sha256: sha, outputDir: importDir })
            if (progress) progress.classList.add('hidden')
            if (result.success) {
                showDownloadStatus(tr('下载成功，共 {n} 字节', { n: result.size_bytes }), true)
                const fileName = sha.substring(0, 16) + '.swf'
                let header = null
                try {
                    header = await tauri.core.invoke('parse_swf_header', { filename: fileName })
                } catch (_) { }

                const sizeStr = (result.size_bytes / 1024).toFixed(1) + 'KB'
                const gameInfo = {
                    id: 'downloaded_' + Date.now(),
                    name: nameInput || ('SWF_' + sha.substring(0, 8)),
                    nameEn: '',
                    description: '从 Flash保存计划 下载',
                    category: '休闲',
                    localFile: '_imports/' + fileName,
                    size: sizeStr,
                    swfVersion: header ? header.version : 0,
                    swfWidth: header ? header.width : 0,
                    swfHeight: header ? header.height : 0,
                    swfFrameCount: header ? header.frame_count : 0,
                    swfFrameRate: header ? header.frame_rate : 0,
                    source: 'Flash保存计划',
                    sha256: sha,
                    color: '#6c5ce7',
                    collectionId: selectedDest,
                }
                const customColDownload = getCustomCollections().find(c => c.id === selectedDest)
                if (customColDownload) {
                    const updatedGames = [...(customColDownload.games || []), gameInfo]
                    updateCustomCollectionGames(selectedDest, updatedGames)
                    flushLibrary()
                } else {
                    saveImportedGame(gameInfo)
                }
                state.lastImportedGame = gameInfo
                playBtn.classList.remove('hidden')
                showToast('下载成功：' + gameInfo.name, 'success')
            } else {
                showDownloadStatus(tr('失败：{msg}', { msg: result.message }), false)
            }
        } catch (e) {
            if (progress) progress.classList.add('hidden')
            showDownloadStatus(tr('下载失败: {msg}', { msg: e }), false)
        }
    } else {
        showDownloadStatus('下载功能仅限 Tauri 桌面应用内使用', false)
    }
}

function bindDownloadProgress() {
    if (!tauri || !tauri.event || typeof tauri.event.listen !== 'function') return
    tauri.event.listen('download-progress', (ev) => {
        const p = ev.payload || {}
        const wrap = document.getElementById('download-progress')
        const bar = wrap && wrap.querySelector('.download-progress-bar')
        const status = document.getElementById('download-status')
        if (!wrap || !bar) return
        const total = Number(p.total || 0)
        const received = Number(p.received || 0)
        wrap.classList.remove('hidden')
        const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0
        bar.style.width = pct + '%'
        if (status) {
            const mb = (n) => (n / 1048576).toFixed(1)
            status.className = 'download-status'
            status.classList.remove('hidden')
            status.textContent = total > 0
                ? tr('下载中 {p}%（{a} / {b} MB）', { p: pct, a: mb(received), b: mb(total) })
                : tr('下载中（{a} MB）', { a: mb(received) })
        }
    })
}

function playImportedGame() {
    const game = state.lastImportedGame
    if (!game) return
    closeModal('import-modal')
    state.currentCollectionId = game.collectionId || '_imports'
    playGame(game, '')
}

function saveImportedGame(gameInfo) {
    addImportedGame(gameInfo)
    state.importedGames = getImportedGames()
    flushLibrary()
}

function loadImportedGames() {
    state.importedGames = getImportedGames().map(g => {
        if (g.localFile && !g.localFile.startsWith('_imports/') && !g.localFile.startsWith('collections/')) {
            return { ...g, localFile: '_imports/' + g.localFile }
        }
        return g
    })
}

function removeImportedGameByFilename(filename) {
    const target = state.importedGames.find(g => (g.localFile ? g.localFile.split('/').pop() : '') === filename)
    if (target) removeImportedGame(target.id)
    state.importedGames = getImportedGames()
    flushLibrary()
}

function showDownloadStatus(msg, ok) {
    const s = document.getElementById('download-status')
    s.className = 'download-status ' + (ok ? 'success' : 'error')
    s.innerHTML = tr(msg)
    s.classList.remove('hidden')
    if (!ok) {
        const hints = []
        if (msg.includes('代理') || msg.includes('proxy') || msg.includes('connect')) {
            hints.push(tr('提示：如使用了 VPN/代理，可尝试设置环境变量 <code>FLASHLITE_NO_PROXY=1</code> 后重启应用'))
        }
        if (msg.includes('timeout') || msg.includes('超时')) {
            hints.push(tr('提示：连接超时，可能是网络不稳定或源站不可达'))
        }
        if (hints.length > 0) {
            s.innerHTML += '<br><span style="font-size:0.85em;opacity:0.8">' + hints.join('<br>') + '</span>'
        }
    }
}

// ===================== EDIT GAME =====================

let _editingGameId = null

function openEditGameModal(game) {
    _editingGameId = game.id
    document.getElementById('edit-name').value = game.name || ''
    document.getElementById('edit-name-en').value = game.nameEn || ''
    document.getElementById('edit-desc').value = game.description || ''
    document.getElementById('edit-category').value = game.category || '休闲'
    const colorBtns = document.querySelectorAll('#edit-color-selector .color-option')
    colorBtns.forEach(b => b.classList.toggle('selected', b.dataset.color === (game.color || '#6c5ce7')))

    const infoBox = document.getElementById('edit-swf-info')
    const parts = []
    if (game.swfVersion > 0) parts.push('SWF v' + game.swfVersion)
    if (game.swfWidth > 0 && game.swfHeight > 0) parts.push(game.swfWidth + '×' + game.swfHeight)
    if (game.swfFrameCount > 0) parts.push(game.swfFrameCount + ' 帧')
    if (game.swfFrameRate > 0) parts.push(game.swfFrameRate.toFixed(1) + ' fps')
    if (parts.length > 0) {
        infoBox.classList.remove('hidden')
        infoBox.querySelector('.edit-swf-label').textContent = parts.join(' · ')
    } else {
        infoBox.classList.add('hidden')
    }

    // Set collectionId selector
    const collSelect = document.getElementById('edit-collection-id')
    const customCols = getCustomCollections()
    const currentColl = game.collectionId || '_imports'
    collSelect.innerHTML = '<option value="_imports">' + tr('独立导入目录') + '</option>'
    for (const col of customCols) {
        collSelect.innerHTML += '<option value="' + col.id + '">' + escHtml(col.name) + '</option>'
    }
    collSelect.value = currentColl

    openModal('edit-game-modal')
    translateDom(document.getElementById('edit-game-modal'))
}

async function saveEditGame() {
    const name = document.getElementById('edit-name').value.trim()
    if (!name) { showToast('请输入游戏名称', 'error'); return }
    const nameEn = document.getElementById('edit-name-en').value.trim()
    const desc = document.getElementById('edit-desc').value.trim()
    const category = document.getElementById('edit-category').value
    const selectedColor = document.querySelector('#edit-color-selector .color-option.selected')
    const color = selectedColor ? selectedColor.dataset.color : '#6c5ce7'
    const newCollectionId = document.getElementById('edit-collection-id').value

    loadImportedGames()
    let gameToMove = null
    let isBuiltin = false
    let srcCollectionId = null
    let srcIsImported = false

    for (const col of getCustomCollections()) {
        const gIdx = (col.games || []).findIndex(g => g.id === _editingGameId)
        if (gIdx !== -1) {
            gameToMove = { ...col.games[gIdx] }
            srcCollectionId = col.id
            break
        }
    }

    if (!gameToMove) {
        const idx = state.importedGames.findIndex(g => g.id === _editingGameId)
        if (idx !== -1) {
            gameToMove = { ...state.importedGames[idx] }
            srcCollectionId = gameToMove.collectionId || '_imports'
            srcIsImported = true
        }
    }

    if (!gameToMove) {
        const builtinCols = getAllCollections().filter(c => !c.isCustom && c.id !== '_imports')
        for (const col of builtinCols) {
            if (!col.gamesUrl) continue
            try {
                const base = col.gamesUrl.substring(0, col.gamesUrl.lastIndexOf('/') + 1)
                const res = await fetch(col.gamesUrl)
                if (!res.ok) continue
                let games = await res.json()
                games = games.map(g => ({ ...g, localFile: base + g.localFile, _builtin: true }))
                const gIdx = games.findIndex(g => g.id === _editingGameId)
                if (gIdx !== -1) {
                    gameToMove = { ...games[gIdx] }
                    isBuiltin = true
                    srcCollectionId = col.id
                    break
                }
            } catch (e) {
                console.warn('Failed to load collection', col.id, e)
            }
        }
    }

    if (!gameToMove) {
        showToast('找不到游戏', 'error')
        return
    }

    gameToMove.name = name
    gameToMove.nameEn = nameEn
    gameToMove.description = desc
    gameToMove.category = category
    gameToMove.color = color
    gameToMove.collectionId = newCollectionId

    const srcInImports = gameToMove.localFile && gameToMove.localFile.startsWith('_imports/')
    const destIsImportsOrCustom = newCollectionId === '_imports' || newCollectionId.startsWith('custom_')

    if (tauri && gameToMove.localFile && isBuiltin) {
        try {
            const newLocalFile = await tauri.core.invoke('copy_swf_file', {
                srcCollectionId: srcCollectionId,
                srcLocalFile: gameToMove.localFile,
                destCollectionId: newCollectionId,
            })
            gameToMove.localFile = newLocalFile
            gameToMove._builtin = false
            showToast('已复制游戏文件到目标合集', 'success')
        } catch (err) {
            showToast('复制游戏文件失败: ' + err, 'error')
            return
        }
    } else if (tauri && gameToMove.localFile && !srcInImports && destIsImportsOrCustom) {
        try {
            const newLocalFile = await tauri.core.invoke('copy_swf_file', {
                srcCollectionId: srcCollectionId,
                srcLocalFile: gameToMove.localFile,
                destCollectionId: newCollectionId,
            })
            gameToMove.localFile = newLocalFile
            showToast('已复制游戏文件到目标合集', 'success')
        } catch (err) {
            showToast('复制游戏文件失败: ' + err, 'error')
        }
    }

    if (newCollectionId === '_imports') {
        if (!srcIsImported) {
            state.importedGames.push(gameToMove)
        } else {
            const idx = state.importedGames.findIndex(g => g.id === _editingGameId)
            if (idx !== -1) {
                state.importedGames[idx] = gameToMove
            }
        }
        saveImportedGames(state.importedGames)
        const customCols = getCustomCollections()
        for (const col of customCols) {
            const gIdx = (col.games || []).findIndex(g => g.id === _editingGameId)
            if (gIdx !== -1) {
                col.games.splice(gIdx, 1)
                col.gameCount = col.games.length
                break
            }
        }
        saveCustomCollections(customCols)
    } else {
        const customCols = getCustomCollections()
        const targetCol = customCols.find(c => c.id === newCollectionId)
        if (targetCol) {
            const existingIdx = (targetCol.games || []).findIndex(g => g.id === _editingGameId)
            if (existingIdx === -1) {
                targetCol.games = [...(targetCol.games || []), gameToMove]
            } else {
                targetCol.games[existingIdx] = gameToMove
            }
            targetCol.gameCount = targetCol.games.length
        }
        if (srcIsImported) {
            const idx = state.importedGames.findIndex(g => g.id === _editingGameId)
            if (idx !== -1) {
                state.importedGames.splice(idx, 1)
                saveImportedGames(state.importedGames)
            }
        }
        for (const col of customCols) {
            if (col.id !== newCollectionId) {
                const gIdx = (col.games || []).findIndex(g => g.id === _editingGameId)
                if (gIdx !== -1) {
                    col.games.splice(gIdx, 1)
                    col.gameCount = col.games.length
                    break
                }
            }
        }
        saveCustomCollections(customCols)
    }

    const curr = state.currentGames.find(g => g.id === _editingGameId)
    if (curr) {
        curr.name = name; curr.nameEn = nameEn; curr.description = desc
        curr.category = category; curr.color = color; curr.collectionId = newCollectionId
        if (isBuiltin) {
            curr.localFile = gameToMove.localFile
            curr._builtin = false
        }
    }

    closeModal('edit-game-modal')

    if (srcCollectionId !== newCollectionId) {
        renderCollections()
        if (state.currentCollectionId === '_imports') {
            loadImportedGames()
            state.currentGames = state.importedGames
            renderGameCards(state.importedGames, '')
        } else if (state.currentCollectionId === newCollectionId || state.currentCollectionId === srcCollectionId) {
            if (state.currentCollectionId === newCollectionId) {
                const col = getCustomCollections().find(c => c.id === state.currentCollectionId)
                if (col) {
                    state.currentGames = col.games || []
                    renderGameCards(col.games || [], '')
                }
            } else {
                if (state.currentCollectionId === '_imports') {
                    state.currentGames = state.importedGames
                } else {
                    const col = getCustomCollections().find(c => c.id === state.currentCollectionId)
                    if (col) {
                        state.currentGames = col.games || []
                    }
                }
                const updatedGames = state.currentGames.filter(g => g.id !== _editingGameId)
                state.currentGames = updatedGames
                renderGameCards(updatedGames, '')
            }
        }
    } else {
        renderGameCards(state.currentGames, '')
    }

    if (state.currentGame && state.currentGame.id === _editingGameId) {
        document.getElementById('game-title-display').textContent = name
        state.currentGame.name = name
    }
    showToast('修改已保存', 'success')
}

// ===================== APPEARANCE =====================

function syncAppearanceUi() {
    const cfg = getAppConfig()
    const ui = cfg.ui || {}
    const mark = (sel, value, attr) => {
        document.querySelectorAll(sel + ' button').forEach(b => {
            b.classList.toggle('active', (b.dataset[attr] || '') === String(value))
        })
    }
    mark('#appearance-theme', ui.theme, 'value')
    mark('#appearance-locale', ui.locale, 'value')
    mark('#appearance-columns', ui.columns, 'value')
    mark('#appearance-density', ui.density, 'value')
    mark('#appearance-sidebar', ui.sidebar, 'value')
    document.querySelectorAll('#appearance-accent button').forEach(b => {
        b.classList.toggle('active', (b.dataset.color || '').toLowerCase() === String(ui.accent || '').toLowerCase())
    })
    const titleInput = document.getElementById('appearance-title')
    if (titleInput) titleInput.value = cfg.home.title || ''
}

async function openAppearanceModal() {
    syncAppearanceUi()
    const pathEl = document.getElementById('appearance-path')
    if (tauri && pathEl) {
        try {
            const paths = await tauri.core.invoke('data_paths')
            pathEl.textContent = '配置文件：' + paths.configFile
        } catch (_) { pathEl.textContent = '配置文件：data/app-config.json' }
    }
    openModal('appearance-modal')
    translateDom(document.getElementById('appearance-modal'))
}

function bindAppearance() {
    const btn = document.getElementById('btn-appearance')
    if (btn) btn.onclick = openAppearanceModal
    const close = document.getElementById('appearance-close-btn')
    if (close) close.onclick = () => closeModal('appearance-modal')
    const modal = document.getElementById('appearance-modal')
    if (modal) modal.addEventListener('click', function (e) { if (e.target === this) closeModal('appearance-modal') })

    const bindSegmented = (id, group, key) => {
        const el = document.getElementById(id)
        if (!el) return
        el.addEventListener('click', async (e) => {
            const target = e.target.closest('button[data-value]')
            if (!target) return
            await saveAppConfig({ [group]: { [key]: target.dataset.value } })
            syncAppearanceUi()
        })
    }
    bindSegmented('appearance-theme', 'ui', 'theme')
    bindSegmented('appearance-locale', 'ui', 'locale')
    bindSegmented('appearance-columns', 'ui', 'columns')
    bindSegmented('appearance-density', 'ui', 'density')
    bindSegmented('appearance-sidebar', 'ui', 'sidebar')

    const accent = document.getElementById('appearance-accent')
    if (accent) {
        accent.addEventListener('click', async (e) => {
            const target = e.target.closest('button[data-color]')
            if (!target) return
            await saveAppConfig({ ui: { accent: target.dataset.color } })
            syncAppearanceUi()
        })
    }

    const preset = document.getElementById('appearance-preset')
    if (preset) {
        preset.addEventListener('click', async (e) => {
            const target = e.target.closest('button[data-preset]')
            if (!target) return
            await applyThemePreset(target.dataset.preset)
            syncAppearanceUi()
            showToast('已套用预设', 'success')
        })
    }

    const titleInput = document.getElementById('appearance-title')
    if (titleInput) {
        titleInput.addEventListener('change', async () => {
            const value = titleInput.value.trim() || '我的 Flash 收藏'
            await saveAppConfig({ home: { title: value } })
            const pageTitle = document.getElementById('page-title')
            if (pageTitle && state.currentPage === 'home') pageTitle.textContent = value
        })
    }

    const reset = document.getElementById('appearance-reset')
    if (reset) {
        reset.onclick = async () => {
            await resetAppConfig()
            syncAppearanceUi()
            const pageTitle = document.getElementById('page-title')
            if (pageTitle && state.currentPage === 'home') pageTitle.textContent = getAppConfig().home.title
            showToast('已恢复默认外观', 'info')
        }
    }
}

// ===================== 外部改动同步（CLI / agent 写入） =====================

document.addEventListener('flashlite:locale', () => {
    try {
        if (state.currentPage === 'home') renderCollections()
        else if (state.currentPage === 'imported') showImportedGames()
        else if (state.currentPage === 'collection' && state.currentCollectionId) showGrid(state.currentCollectionId)
    } catch (_) { }
})

let _lastLibraryStamp = ''

async function bindExternalSync() {
    const lib = await reloadLibrary()
    _lastLibraryStamp = lib.updatedAt || ''

    window.addEventListener('focus', async () => {
        try {
            const next = await reloadLibrary()
            const stamp = next.updatedAt || ''
            const cfgBefore = JSON.stringify(getAppConfig())
            await reloadUiConfig()
            const cfgChanged = JSON.stringify(getAppConfig()) !== cfgBefore
            if (stamp && stamp !== _lastLibraryStamp) {
                _lastLibraryStamp = stamp
                if (state.currentPage === 'home') {
                    renderCollections()
                } else if (state.currentPage === 'imported') {
                    loadImportedGames()
                    showImportedGames()
                } else if (state.currentPage === 'collection' && state.currentCollectionId) {
                    showGrid(state.currentCollectionId)
                }
                showToast('检测到外部更新，已刷新', 'info')
            } else if (cfgChanged) {
                if (state.currentPage === 'home') renderCollections()
            }
        } catch (_) { }
    })
}

// ===================== INIT =====================

async function init() {
    await Promise.all([loadCollections(), loadAppConfig()])

    if (tauri) {
        try {
            state.fpAvailable = await tauri.core.invoke('flash_player_available')
        } catch (_) {
            state.fpAvailable = false
        }
    }

    loadImportedGames()
    initImportDestSelectors()
    initSidebar()
    initConfirmModal()
    bindAppearance()
    bindDownloadProgress()
    bindExternalSync()

    navigateTo('home')

    // Navigation
    document.getElementById('back-btn').addEventListener('click', showGridFromPlayer)
    document.getElementById('back-col-btn').addEventListener('click', () => navigateTo(state.prevPage === 'imported' ? 'imported' : 'home'))

    // Player controls
    document.getElementById('btn-save').addEventListener('click', openSaveManager)
    document.getElementById('btn-controls').addEventListener('click', showControls)
    document.getElementById('btn-fp').addEventListener('click', launchFlashPlayer)
    document.getElementById('btn-fullscreen').addEventListener('click', toggleFullscreen)

    // Fullscreen event listener
    document.addEventListener('fullscreenchange', handleFullscreenChange)

    // Save modal
    document.getElementById('save-close-btn').addEventListener('click', closeSaveManager)
    document.getElementById('btn-backup').addEventListener('click', backupAllSaves)
    document.getElementById('btn-restore').addEventListener('click', () => document.getElementById('restore-input').click())
    document.getElementById('restore-input').addEventListener('change', (e) => {
        if (e.target.files.length) { restoreSaves(e.target.files[0]); e.target.value = '' }
    })
    document.getElementById('save-modal').addEventListener('click', function (e) { if (e.target === this) closeSaveManager() })

    // Museum
    document.getElementById('museum-prev-btn').addEventListener('click', prevMuseumScene)
    document.getElementById('museum-next-btn').addEventListener('click', nextMuseumScene)
    document.getElementById('museum-exit-btn').addEventListener('click', exitMuseum)

    document.addEventListener('keydown', function (e) {
        const playerContainer = document.getElementById('player-container')
        if (!playerContainer.classList.contains('hidden') && state.ruffleInstance) {
            if (e.key === 'Escape' && state.isFullscreen) {
                toggleFullscreen()
            }
        }
    })

    // Pause Ruffle on blur
    window.addEventListener('blur', () => { if (state.ruffleInstance) state.ruffleInstance.pause() })
    window.addEventListener('focus', () => {
        document.body.style.transform = 'translateZ(0)'
        requestAnimationFrame(() => { document.body.style.transform = '' })
    })
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            if (state.ruffleInstance) state.ruffleInstance.pause()
        } else {
            document.body.style.transform = 'translateZ(0)'
            requestAnimationFrame(() => { document.body.style.transform = '' })
        }
    })

    // Search
    document.getElementById('search-input').addEventListener('input', filterGames)

    // Edit game modal
    document.getElementById('edit-close-btn')?.addEventListener('click', () => closeModal('edit-game-modal'))
    document.getElementById('edit-game-modal')?.addEventListener('click', function (e) { if (e.target === this) closeModal('edit-game-modal') })
    document.getElementById('btn-save-edit')?.addEventListener('click', saveEditGame)
    document.querySelectorAll('#edit-color-selector .color-option').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#edit-color-selector .color-option').forEach(b => b.classList.remove('selected'))
            btn.classList.add('selected')
        })
    })

    // Import modal
    document.getElementById('btn-import').addEventListener('click', () => openImportModal('drop'))
    document.getElementById('import-close-btn').addEventListener('click', () => closeModal('import-modal'))
    document.getElementById('import-modal').addEventListener('click', function (e) { if (e.target === this) closeModal('import-modal') })

    document.getElementById('btn-play-imported')?.addEventListener('click', playImportedGame)
    document.getElementById('btn-play-downloaded')?.addEventListener('click', playImportedGame)

    // New collection
    document.getElementById('btn-new-collection')?.addEventListener('click', openNewCollectionModal)
    document.getElementById('new-col-close-btn')?.addEventListener('click', closeNewCollectionModal)
    document.getElementById('new-collection-modal')?.addEventListener('click', function (e) { if (e.target === this) closeNewCollectionModal() })
    document.getElementById('btn-create-collection')?.addEventListener('click', createNewCollection)

    document.querySelectorAll('.icon-option').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.icon-option').forEach(b => b.classList.remove('selected'))
            btn.classList.add('selected')
            selectedIcon = btn.dataset.icon
        })
    })
    document.querySelectorAll('.color-option').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.color-option').forEach(b => b.classList.remove('selected'))
            btn.classList.add('selected')
            selectedColor = btn.dataset.color
        })
    })

    const dropZone = document.getElementById('drop-zone')
    const fileInput = document.getElementById('file-input')
    dropZone.addEventListener('click', () => fileInput.click())
    fileInput.addEventListener('change', () => { if (fileInput.files.length) handleFileDrop(fileInput.files) })

    document.getElementById('btn-download').addEventListener('click', startDownload)
    document.getElementById('sha-input').addEventListener('keydown', e => { if (e.key === 'Enter') startDownload() })

    // Collection list (JSON)
    document.getElementById('btn-import-list').addEventListener('click', () => document.getElementById('list-input').click())
    document.getElementById('list-input').addEventListener('change', (e) => {
        if (e.target.files.length) { importCollectionListFile(e.target.files[0]); e.target.value = '' }
    })
    document.getElementById('btn-export-list').addEventListener('click', exportCollections)

    // Import tabs
    document.querySelectorAll('.import-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.import-tab').forEach(t => t.classList.remove('active'))
            tab.classList.add('active')
            document.querySelectorAll('.import-tab-content').forEach(c => c.classList.add('hidden'))
            document.getElementById('import-tab-' + tab.dataset.tab).classList.remove('hidden')
        })
    })

    // About page resource links
    document.getElementById('footer-resources')?.addEventListener('click', e => {
        e.preventDefault()
        navigateTo('about')
    })

    // Credits modal
    document.getElementById('footer-credits')?.addEventListener('click', e => {
        e.preventDefault()
        openModal('credits-modal')
    })
    document.getElementById('credits-close-btn')?.addEventListener('click', () => closeModal('credits-modal'))
    document.getElementById('credits-modal')?.addEventListener('click', function (e) { if (e.target === this) closeModal('credits-modal') })
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init)
} else {
    init()
}
