import { retention } from '../../shared/index.mjs'
const DB_NAME = 'link-reader-demo'
const STORE = 'books'

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function transact(mode, action) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode)
    const request = action(transaction.objectStore(STORE))
    transaction.oncomplete = () => { db.close(); resolve(request.result) }
    transaction.onabort = () => { db.close(); reject(transaction.error || request.error) }
  })
}

const all = () => transact('readonly',store=>store.getAll())
export const getBooks = async () => (await all()).filter(b=>!b.removedAt)
export const getBook = id => transact('readonly', store => store.get(id))
export const saveBook = book => transact('readwrite', store => store.put(book))
export async function removeBook(id){
  const book=await getBook(id)
  if(book)await saveBook({...book,removedAt:Date.now()})
}
export async function recycle(action='list',id){
  const keep=[]
  for(const book of await all()){
    if(!book.removedAt)continue
    if(action==='empty'||action==='delete'&&book.id===id||Date.now()-book.removedAt>=retention)
      await transact('readwrite',store=>store.delete(book.id))
    else if(action==='restore'&&book.id===id)await saveBook({...book,removedAt:undefined})
    else keep.push(book)
  }
  return keep
}
