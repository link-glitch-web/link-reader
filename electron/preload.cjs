const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('readerDesktop', Object.freeze({
  onSystemTheme: cb=>{ipcRenderer.on('system:theme',(_,dark)=>cb(dark))},
  read: options => ipcRenderer.invoke('records:read', options),
  write: options => ipcRenderer.invoke('records:write', options),
  finishRestore: commit => ipcRenderer.invoke('books:finishRestore', commit),
  restore: (book, bytes) => ipcRenderer.invoke('books:restore', book, bytes),
  onExtras: handler => ipcRenderer.on('extras:request', async (_, key, payload) => {
    try { ipcRenderer.send('extras:reply', key, await handler(payload)) }
    catch { ipcRenderer.send('extras:reply', key, null) }
  }),
  download: (url,small,lan,id,init) => ipcRenderer.invoke('catalog:get',url,small,lan,id,init),
  cancelDownload: id=>ipcRenderer.invoke('catalog:cancel',id),
  onDownload: cb=>ipcRenderer.on('catalog:progress',(_,data)=>cb(data)),
  addFile: (name,data) => ipcRenderer.invoke('catalog:import',name,data),
  listBooks: () => ipcRenderer.invoke('books:list'),
  getBook: id => ipcRenderer.invoke('books:get', id),
  releaseBook: () => ipcRenderer.invoke('books:release'),
  onShelfChanged: callback => ipcRenderer.on('books:changed', () => callback()),
  dictionary:url=>ipcRenderer.invoke('dictionary',url),
  readChunk:(id,offset,length)=>ipcRenderer.invoke('books:chunk',id,offset,length),
  readBook: id => ipcRenderer.invoke('books:read', id),
  readImport: (index, offset, length) => ipcRenderer.invoke('books:read-import', index, offset, length),
  saveImport: (index, hash, style) => ipcRenderer.invoke('books:save-import', index, hash, style),
  clearImport: () => ipcRenderer.invoke('books:clear-import'),
  importBooks: () => ipcRenderer.invoke('books:import'),
  updateBook: (id, patch) => ipcRenderer.invoke('books:update', id, patch),
  recycle: (action,id) => ipcRenderer.invoke('books:trash',action,id),
  removeBook: (id, all) => ipcRenderer.invoke('books:remove', id, all),
  revoke: () => ipcRenderer.invoke('sync:revoke'),
  startSync: () => ipcRenderer.invoke('sync:start'),
  stopSync: () => ipcRenderer.invoke('sync:stop'),
  onExpired: cb => ipcRenderer.on('sync:expired', cb),
  syncInfo: () => ipcRenderer.invoke('sync:info'),
  onCloseRequested: callback => ipcRenderer.on('reader:flush', () => callback()),
  closeReady: () => ipcRenderer.invoke('reader:close-ready')
}))
