import { mergeAnnotations,validItems,bookmarkItems } from './annotations.js'
// Synchronous view for the reader, ordered durable writes for native shells.
let backend, notify
const failures = new Map()
const shards = new Map()
let queue = Promise.resolve()
const values = new Map()
const stats = 'link-reading-time-v1'
const tracked = k => k === stats || k === 'sources-v3' || /^(notes:|marks:|alias:|link-progress-|excluded:)/.test(k)
function enqueue(key, value) {
  queue = queue.then(() => backend.write({ key, value }))
    .then(() => { failures.delete(key) })
    .catch(error => { failures.set(key, error); notify(error) })
}
function publish(shard,write=true) {
  const marks=new Map()
  for(const m of shard.items) if(m.type==='bookmark' && !m.deleted)
    marks.set(m.at,{at:m.at,label:m.label,...(m.locator.cfi?{cfi:m.locator.cfi}:{})})
  values.set('marks:'+shard.id,JSON.stringify([...marks.values()]))
  values.set('notes:'+shard.id,JSON.stringify(shard.items.filter(n=>n.type!=='bookmark')))
  if(write) enqueue(shard.path,JSON.stringify(shard.items))
}
export function annotations(id) {
  return shards.get('marks:'+id)?.items
}
export function replaceAnnotations(id,items) {
  const shard=shards.get('marks:'+id)
  if(!shard) throw Error('书籍记录尚未就绪')
  shard.items=validItems(items,shard.hash)
  publish(shard)
}
function persist(key) {
  const shard=shards.get(key)
  if(shard) {
    const items=JSON.parse(values.get(key)||'[]')
    const bookmarks=shard.items.filter(n=>n.type==='bookmark')
    const notes=shard.items.filter(n=>n.type!=='bookmark')
    shard.items=key.startsWith('marks:') ? bookmarkItems(items,bookmarks,shard.hash,shard.type).concat(notes) :
      bookmarks.concat(validItems(items,shard.hash))
    publish(shard)
    return
  }
  const data = key === stats ? values.get(stats) || '{}' :
    JSON.stringify(Object.fromEntries([...values].filter(([k]) => k !== stats && !shards.has(k))))
  enqueue(key === stats ? 'stats' : 'profile', data)
}
export async function flushRecords() {
  await queue
  if (failures.size) throw failures.values().next().value
}
export async function bindBooks(books) {
  if (!backend) return
  let migrated = false
  for (const { id, contentHash: hash, type } of books) {
    const key = 'marks:' + id
    if (!/^[a-f0-9]{64}$/.test(hash) || shards.has(key) || books.some(b => b.id !== id && b.contentHash === hash)) continue
    const path = 'books/' + hash + '/annotations'
    const items = JSON.parse((await backend.read({ key: path })).value || '[]')
    if(shards.has(key)) continue
    const shard={hash,id,path,type,items:validItems(items,hash)}
    const notes='notes:'+id
    const legacy=values.has(key)||values.has(notes)
    if(legacy) {
      const existing=new Set(items.filter(m=>m.type==='bookmark').map(m=>m.at))
      const additions=JSON.parse(values.get(key)||'[]').filter(m=>!existing.has(m.at))
      const incoming=validItems(JSON.parse(values.get(notes)||'[]'),hash)
      shard.items=mergeAnnotations(shard.items,bookmarkItems(additions,[],hash,type).concat(incoming))
      migrated=true
    }
    shards.set(key,shard)
    shards.set(notes,shard)
    publish(shard,legacy)
  }
  if (migrated) { await flushRecords(); persist('profile'); await flushRecords() }
}
export const records = {
  getItem(k) { return backend && tracked(k) ? values.get(k) ?? null : localStorage.getItem(k) },
  setItem(k, v) {
    if (!backend || !tracked(k)) return localStorage.setItem(k, v)
    values.set(k, String(v))
    persist(k)
  },
  removeItem(k) {
    if (!backend || !tracked(k)) return localStorage.removeItem(k)
    values.delete(k)
    persist(k)
  }
}
// Metadata only. Book files and the original per-book annotation shards stay in place.
export async function snapshotBeforeV5(store,list){
  if((await store.read({key:'before-v5'})).value)return
  const books=(await list()).map(({blob,...book})=>book)
  const storage=globalThis.localStorage
  const time=(await store.read({key:'stats'})).value || storage?.getItem(stats)
  const profile=(await store.read({key:'profile'})).value
  const preferences=Object.fromEntries(Object.keys(storage||{})
    .filter(k=>k!=='link-sync-secret' && (tracked(k)||/^(link-|removed:|lineWidth$)/.test(k)))
    .map(k=>[k,storage.getItem(k)]))
  const snapshot={books,stats:JSON.parse(time||'{}')}
  if(profile)snapshot.profile=JSON.parse(profile)
  if(Object.keys(preferences).length)snapshot.preferences=preferences
  for(const {contentHash} of books){
    if(!/^[a-f0-9]{64}$/.test(contentHash))continue
    const {value}=await store.read({key:'books/'+contentHash+'/annotations'})
    if(value)(snapshot.annotations??={})[contentHash]=JSON.parse(value)
  }
  await store.write({key:'before-v5',value:JSON.stringify(snapshot)})
}

export async function initRecords(store, onError) {
  if (!store) return
  backend = store
  notify = onError
  const profile = JSON.parse((await store.read({ key: 'profile' })).value || '{}')
  for (const [k,v] of Object.entries(profile)) values.set(k, v)
  const time = (await store.read({ key: 'stats' })).value
  if (time && time !== '{}') values.set(stats, time)
  const keys = Object.keys(localStorage).filter(tracked)
  for (const k of keys) if (!values.has(k)) values.set(k, localStorage.getItem(k))
  if (keys.length) {
    persist('profile')
    persist(stats)
    await flushRecords()
    for (const k of keys) localStorage.removeItem(k)
  }
}

export async function browserRecords() {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('link-reader-records', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('records')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  function transact(key, value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction('records', value === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore('records')
      const request = value === undefined ? store.get(key) : store.put(value, key)
      tx.oncomplete = () => resolve({ value: request.result })
      tx.onabort = () => reject(tx.error)
    })
  }
  function cache(prefix,clear=false){
    if(!['cover:','index:','source:'].includes(prefix)) throw Error('未知缓存')
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('records',clear?'readwrite':'readonly')
      const cursor=tx.objectStore('records').openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'))
      let size=0
      cursor.onsuccess=()=>{
        const row=cursor.result
        if(!row)return
        size+=new Blob([row.value]).size
        if(clear)row.delete()
        row.continue()
      }
      tx.oncomplete=()=>resolve(size)
      tx.onabort=()=>reject(tx.error)
    })
  }
  return { cache,close:()=>db.close(),read: ({ key }) => transact(key), write: ({ key, value }) => transact(key, value) }
}
