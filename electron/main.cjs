const path = require('node:path')
const os = require('node:os')
const { pathToFileURL } = require('node:url')
const { app, nativeTheme, BrowserWindow, dialog, ipcMain, protocol, net, session } = require('electron')
const { createLibrary } = require('./library.cjs')
const { createSyncServer } = require('./sync-server.cjs')

protocol.registerSchemesAsPrivileged([{ scheme: 'link-reader', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

let mainWindow
let library
let syncServer
let syncError
let readingId = null
let closeReady = false
const devUrl = process.env.LINK_READER_DEV_URL
const profileDir = process.env.LINK_READER_DATA_DIR || path.join(app.getPath('appData'), 'LinkReaderOSS')
app.setPath('userData', profileDir)
app.setPath('sessionData', profileDir)

function trusted(event) {
  if (event.sender !== mainWindow?.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('请求来源无效')
  const origin = new URL(event.senderFrame.url)
  if (devUrl ? origin.origin !== new URL(devUrl).origin : origin.protocol !== 'link-reader:' || origin.host !== 'app') throw new Error('请求来源无效')
}
function handle(channel, operation) {
  ipcMain.handle(channel, (event, ...args) => { trusted(event); return operation(...args) })
}

const requests = new Map()
ipcMain.on('extras:reply', (event, key, response) => {
  trusted(event)
  requests.get(key)?.(response)
})
function exchange(payload) {
  if (readingId || !mainWindow) throw Error('请先返回电脑书架')
  return new Promise((resolve, reject) => {
    const key = require('node:crypto').randomUUID()
    const timer = setTimeout(() => { requests.delete(key); reject(Error('同步超时')) }, 8000)
    requests.set(key, value => {
      clearTimeout(timer)
      requests.delete(key)
      if (value) resolve(value)
      else reject(Error('同步失败'))
    })
    mainWindow.webContents.send('extras:request', key, payload)
  })
}

app.whenReady().then(async () => {
  library = createLibrary(app.getPath('userData'))
  let idle, lifecycle = Promise.resolve()
  function schedule(job) {
    lifecycle = lifecycle.catch(() => {}).then(job)
    return lifecycle
  }
  function stop() {
    return schedule(async () => {
      clearTimeout(idle)
      const previous = syncServer
      syncServer = null
      await previous?.close()
    })
  }
  function activity() {
    if (!syncServer) return
    clearTimeout(idle)
    idle = setTimeout(() => {
      stop()
      mainWindow?.webContents.send('sync:expired')
    }, 600000)
  }
  handle('sync:stop', stop)
  handle('sync:revoke', async () => {
    await stop()
    await require('node:fs/promises').rm(path.join(app.getPath('userData'), 'sync-key.bin'), { force: true })
  })
  handle('sync:start', () => schedule(async () => {
    syncError = null
    try {
      syncServer ??= await createSyncServer(library, app.getPath('userData'), 17858, {
        exchange, activity, vault: require('electron').safeStorage,
        isReading: id => readingId === id,
        changed: () => mainWindow?.webContents.send('books:changed')
      })
      activity()
    } catch (error) { syncError = error.message }
  }))
  if (!devUrl) {
    const assets = path.resolve(__dirname, '../dist')
    protocol.handle('link-reader', request => {
      const url = new URL(request.url)
      if (url.host !== 'app') return new Response('Not found', { status: 404 })
      const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
      const file = path.resolve(assets, relative)
      if (file !== assets && !file.startsWith(assets + path.sep)) return new Response('Not found', { status: 404 })
      return net.fetch(pathToFileURL(file).toString())
    })
  }
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const reader = contents === mainWindow?.webContents && details.isMainFrame &&
      details.requestingUrl === contents.getURL()
    callback(permission === 'fullscreen' && !!reader)
  })
  const recordFile = key => {
    if (!['profile','stats','before-v5'].includes(key) && !(typeof key === 'string' && /^books\/[a-f0-9]{64}\/annotations$/.test(key))) throw Error('记录无效')
    return path.join(app.getPath('userData'), key + '.json')
  }
  handle('records:read', async ({ key }) => {
    try { return { value: await require('node:fs/promises').readFile(recordFile(key), 'utf8') } }
    catch (error) { if (error.code === 'ENOENT') return {}; throw error }
  })
  handle('records:write', ({ key, value }) => {
    JSON.parse(value)
    return require('./durable.cjs').atomic(recordFile(key), value)
  })
  handle('books:finishRestore', commit => library.finishRestore(commit))
  handle('books:restore', (book, bytes) => library.importSyncedBook(book, Buffer.from(bytes), null, true))
  handle('catalog:get', (url,small,lan,id,init)=>require('./catalog.cjs').catalog(url,small,lan,id,data=>mainWindow?.webContents.send('catalog:progress',data),init))
  handle('catalog:cancel',require('./catalog.cjs').cancel)
  handle('catalog:import', async (name, data) => {
    if (typeof name !== 'string' || !/^[^<>:"/\\|?*]{1,150}\.(txt|epub|pdf)$/i.test(name) || !(data instanceof Uint8Array) || data.length > 52428800) throw Error('书籍无效')
    const fs = require('node:fs/promises')
    const folder = await fs.mkdtemp(path.join(app.getPath('temp'), 'link-book-'))
    try {
      const file = path.join(folder,name)
      await fs.writeFile(file,data)
      return await library.importPaths([file])
    } finally { await fs.rm(folder,{recursive:true,force:true}) }
  })
  handle('books:list', () => library.listBooks())
  handle('books:get', async id => {
    readingId = id
    await library.flush()
    return library.getBook(id)
  })
  handle('books:release', () => { readingId = null })
  handle('dictionary',url=>{
    if(typeof url==='string' && url.startsWith('https://www.baidu.com/s?wd=')) return require('electron').shell.openExternal(url)
  })
  handle('books:chunk', (id,offset,length=1048576)=>library.readBookChunk(id,offset,length))
  handle('books:read', id => library.readBook(id))
  handle('books:update', (id, patch) => library.updateBook(id, patch))
  handle('books:trash', (action,id) => library.recycle(action,id))
  handle('books:remove', (id, all) => library.removeBook(id, all))
  handle('sync:info', () => ({
    pin: syncServer?.pin, expires: syncServer?.expires,
    port: syncServer?.port || null,
    secret: syncServer?.secret || null,
    error: syncError || null,
    addresses: Object.entries(os.networkInterfaces()).flatMap(([name, items]) => items
      .filter(item => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
      .map(item => ({ name, address: item.address })))
  }))
  handle('reader:close-ready', async () => { await library.flush(); closeReady = true; mainWindow.close() })
  let selectedFiles = []
  handle('books:import', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '导入书籍', properties: ['openFile', 'multiSelections'],
      filters: [{ name: '电子书', extensions: ['txt', 'pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz'] }, { name: '所有文件', extensions: ['*'] }]
    })
    selectedFiles = result.filePaths
    return selectedFiles.map((file, index) => ({ name: path.basename(file), index }))
  })
  handle('books:read-import', async (index, offset, length) => {
    const source = Number.isInteger(index) ? selectedFiles[index] : null
    if (!source) throw Error('无法读取所选文件')
    const handle = await require('node:fs/promises').open(source, 'r')
    try {
      const info = await handle.stat()
      if (!info.isFile()) throw Error('无法读取所选文件')
      if (!info.size || info.size > require('../shared/book-limits.json').maxBookBytes) return { size: info.size }
      if (offset === undefined) return { size: info.size }
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) ||
          length < 1 || length > 1048576 || offset + length > info.size) throw Error('读取范围无效')
      const data = Buffer.alloc(length)
      for (let done = 0; done < length;) {
        const { bytesRead } = await handle.read(data, done, length - done, offset + done)
        if (!bytesRead) throw Error('文件内容不完整')
        done += bytesRead
      }
      return { size: info.size, data }
    } finally { await handle.close() }
  })
  handle('books:save-import', (index, hash, style) => {
    const file = Number.isInteger(index) ? selectedFiles[index] : null
    delete selectedFiles[index]
    if (!file || !/^[a-f0-9]{64}$/.test(hash)) throw Error('无法读取所选文件')
    return library.importPaths([file], hash, style)
  })
  handle('books:clear-import', () => { selectedFiles = [] })
  mainWindow = new BrowserWindow({ icon: path.join(__dirname,'link.ico'), width: 1180, height: 780, minWidth: 760, minHeight: 560, show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true } })
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url)
      if (target.protocol === 'https:' || target.protocol === 'http:') require('electron').shell.openExternal(url)
    } catch {}
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => { if (url !== mainWindow.webContents.getURL()) event.preventDefault() })
  mainWindow.on('close', event => { if (!closeReady) { event.preventDefault(); mainWindow.webContents.send('reader:flush') } })
  mainWindow.webContents.on('render-process-gone', stop)
  mainWindow.webContents.on('did-start-loading', stop)
  const publishTheme=()=>mainWindow.webContents.send('system:theme',nativeTheme.shouldUseDarkColors)
  nativeTheme.on('updated',publishTheme)
  mainWindow.once('closed',()=>nativeTheme.off('updated',publishTheme))
  mainWindow.once('ready-to-show', () => mainWindow.show())
  await mainWindow.loadURL(devUrl || 'link-reader://app/index.html')
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('before-quit', () => { syncServer?.close().catch(() => {}) })
