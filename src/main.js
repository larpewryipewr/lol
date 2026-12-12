const { app, BrowserWindow, WebContentsView, ipcMain, session, Menu, dialog } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { webURL, resolveInput } = require('./core')
const { endpoint, query } = require('./ai')

const shellURL = pathToFileURL(path.join(__dirname, 'index.html')).href
const prefs = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true }
let win, active, nextID = 0, panel = false, running
const tabs = new Map()
const closed = []
const keys = new Map()
const send = (type, data) => {
  if (win && !win.isDestroyed()) win.webContents.send('update', type, data)
}

function layout() {
  const [width, height] = win.getContentSize()
  for (const tab of tabs.values()) {
    if (!tab.view) continue
    const visible = tab === active && !tab.error
    tab.view.setVisible(visible)
    if (visible) tab.view.setBounds({ x: 0, y: 96, width: width - (panel ? 370 : 0), height: height - 96 })
  }
}

function update() {
  const list = [...tabs.values()].map(({ id, wc, error, target }) => ({
    id, error, url: error ? target : wc?.getURL() || target,
    title: error ? 'Ошибка загрузки' : wc?.getTitle() || target || 'Новая вкладка',
    loading: !!wc?.isLoading(), back: !!wc?.navigationHistory.canGoBack(),
    forward: !!wc?.navigationHistory.canGoForward()
  }))
  send('tabs', { list, active: active.id, restore: closed.length > 0 })
}
function show(tab) {
  if (!tab) return
  active = tab
  layout()
  update()
  if (tab.wc && !tab.error) tab.wc.focus()
  else shortcut('address')
}
function create(url, background = false) {
  const tab = { id: ++nextID, target: '' }
  tabs.set(tab.id, tab)
  if (url) navigate(tab, url)
  if (!background) show(tab)
  else update()
}
function close(id) {
  const tab = tabs.get(id)
  if (!tab) return
  const idx = [...tabs.keys()].indexOf(id)
  const url = webURL(tab.wc?.getURL() || tab.target)
  if (url) {
    closed.unshift(url)
    closed.length = Math.min(20, closed.length)
  }
  tabs.delete(id)
  if (tab.view) {
    win.contentView.removeChildView(tab.view)
    tab.wc.close()
  }
  if (!tabs.size) create()
  else if (active === tab) show([...tabs.values()][Math.min(idx, tabs.size - 1)])
  else update()
}

function attach(tab) {
  const view = new WebContentsView({ webPreferences: { ...prefs, partition: 'persist:sites' } })
  tab.view = view
  const wc = tab.wc = view.webContents
  view.setVisible(false)
  win.contentView.addChildView(view)
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (webURL(url)) setImmediate(() => {
      if (!wc.isDestroyed()) create(url, disposition === 'background-tab')
    })
    return { action: 'deny' }
  })
  for (const event of ['will-navigate', 'will-redirect']) {
    wc.on(event, (e, url) => { if (!webURL(url)) e.preventDefault() })
  }
  const refresh = () => { if (tabs.has(tab.id)) update() }
  for (const event of ['did-start-loading', 'did-stop-loading', 'page-title-updated']) wc.on(event, refresh)
  wc.on('did-start-navigation', (event, url, inPlace, main) => {
    if (main && webURL(url)) {
      tab.error = ''
      tab.target = url
      layout()
      refresh()
    }
  })
  wc.on('did-navigate-in-page', refresh)
  wc.on('did-finish-load', () => {
    if (!tab.error && webURL(wc.getURL())) send('visit', { url: wc.getURL(), title: wc.getTitle() })
    refresh()
  })
  function fail(reason, url) {
    if (!tabs.has(tab.id)) return
    tab.error = reason
    if (webURL(url)) tab.target = url
    layout()
    update()
  }
  wc.on('did-fail-load', (_, code, reason, url, main) => {
    if (main && code !== -3) fail(reason, url)
  })
  wc.on('render-process-gone', () => fail('Вкладка остановлена'))
  wc.on('before-input-event', shortcuts)
  wc.on('context-menu', (_, { selectionText, linkURL, isEditable }) => {
    const items = []
    if (webURL(linkURL)) items.push({ label: 'Открыть в новой вкладке', click: () => create(linkURL) })
    if (selectionText) items.push({ role: 'copy', label: 'Копировать' },
      { label: 'Спросить у ИИ о выделенном', click: () => send('selection', selectionText.slice(0, 12000)) })
    if (isEditable) items.push({ role: 'paste', label: 'Вставить' })
    items.push({ label: 'Обновить', click: () => wc.reload() })
    Menu.buildFromTemplate(items).popup({ window: win })
  })
}
function navigate(tab, url) {
  if (!webURL(url)) return
  if (!tab.view) attach(tab)
  tab.error = ''
  tab.target = url
  layout()
  tab.wc.loadURL(url).catch(() => {}) // did-fail-load handles errors
  if (active === tab) tab.wc.focus()
  update()
}
function shortcut(name) {
  win.webContents.focus()
  send('shortcut', name)
}
function shortcuts(event, input) {
  if (input.type !== 'keyDown') return
  const key = input.code
  if (input.control && !input.alt) {
    const action = { KeyT: input.shift ? 'restore' : 'new', KeyW: 'close', KeyR: 'reload',
      KeyL: 'address', KeyD: 'bookmark', KeyB: 'bookmarks', KeyH: 'history',
      KeyJ: 'ai', Tab: input.shift ? 'prev' : 'next' }[key]
    if (action) {
      event.preventDefault()
      if (['address', 'bookmark', 'bookmarks', 'history', 'ai'].includes(action)) shortcut(action)
      else execute(action)
    }
  } else if (key === 'F5') execute('reload')
  else if (input.alt && key === 'ArrowLeft') execute('back')
  else if (input.alt && key === 'ArrowRight') execute('forward')
}

async function execute(action, data) {
  const wc = active?.wc
  const nav = wc?.navigationHistory
  switch (action) {
    case 'init': create(); return
    case 'new': return create()
    case 'select': return show(tabs.get(data))
    case 'close': return close(data ?? active.id)
    case 'restore': if (closed.length) create(closed.shift()); return
    case 'next':
    case 'prev': {
      const all = [...tabs.values()]
      return show(all[(all.indexOf(active) + (action === 'next' ? 1 : -1) + all.length) % all.length])
    }
    case 'go': {
      const url = resolveInput(data.input, data.engine)
      if (!url) return false
      navigate(active, url)
      return true
    }
    case 'back': if (nav?.canGoBack()) nav.goBack(); return
    case 'forward': if (nav?.canGoForward()) nav.goForward(); return
    case 'stop': wc?.stop(); return
    case 'reload': if (active.error) navigate(active, active.target); else wc?.reload(); return
    case 'min': win.minimize(); return
    case 'max': if (win.isMaximized()) win.unmaximize(); else win.maximize(); return
    case 'quit': win.close(); return
    case 'panel': panel = !!data; layout(); win.webContents.focus(); return
    case 'context':
      if (!wc || active.error) return ''
      return wc.executeJavaScriptInIsolatedWorld(1001, [{ code: 'document.body.innerText.slice(0,12000)' }]).catch(() => '')
    case 'forget': keys.clear(); running?.abort(); return
    case 'cancel': running?.abort(); return
    case 'models':
    case 'ask': {
      if (running) return { error: 'Дождитесь завершения запроса.' }
      running = new AbortController()
      try {
        const scope = data.provider + ':' + endpoint(data.provider, data.base)
        if (data.key.trim()) keys.set(scope, data.key.trim())
        return { result: await query(data, keys.get(scope), action === 'models', running.signal) }
      } catch (e) { return { error: e.message } }
      finally { running = null }
    }
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  const sites = session.fromPartition('persist:sites')
  sites.setPermissionCheckHandler(() => false)
  sites.setPermissionRequestHandler((wc, permission, callback) => callback(false))
  sites.on('will-download', (event, item) => {
    const file = dialog.showSaveDialogSync(win, { title: 'Сохранить загрузку', defaultPath: path.basename(item.getFilename()) })
    if (file) item.setSavePath(file)
    else event.preventDefault()
  })
  win = new BrowserWindow({ width: 1300, height: 840, minWidth: 860, minHeight: 600, frame: false,
    icon: path.join(__dirname, 'icon.png'), backgroundColor: '#171624',
    webPreferences: { ...prefs, preload: path.join(__dirname, 'preload.js') } })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('before-input-event', shortcuts)
  ipcMain.handle('browser', (event, action, data) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url !== shellURL) throw Error('Forbidden')
    return execute(action, data)
  })
  win.on('resize', layout)
  win.on('closed', () => {
    running?.abort()
    for (const tab of tabs.values()) tab.wc?.close()
    app.quit()
  })
  win.loadURL(shellURL)
})
