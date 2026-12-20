import { manageTrash, hydrate, commitBooks, removalLog } from '../../shared/index.mjs'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Preferences } from '@capacitor/preferences'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { MAX_BOOK_BYTES } from './reader-utils.js'

const INDEX_KEY = 'link-reader-books-v2'
const CHUNK_BYTES = 1024 * 1024
const VALID_ID = /^[a-f0-9-]{36}$/

function toBase64(bytes) {
  if (bytes.toBase64) return bytes.toBase64()
  const parts = []
  for (let start = 0; start < bytes.length; start += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(start, start + 8192)))
  }
  return btoa(parts.join(''))
}

function fromBase64(value) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value)
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function bookPath(book) {
  if (!VALID_ID.test(book.id) || !['txt', 'pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz'].includes(book.type)) throw new Error('书籍记录无效')
  return `books/${book.id}.${book.type}`
}

export function createAndroidStore({ files = Filesystem, preferences = Preferences, convertFileSrc = Capacitor.convertFileSrc } = {}) {
  const native = Capacitor.getPlatform() === 'android' ? registerPlugin('PrivateFiles') : null
  let pending = Promise.resolve()
  const serial = job => {
    const result = pending.then(job)
    pending = result.catch(() => {})
    return result
  }

  const readJson = async key => JSON.parse((await native.read({ key })).value || 'null')
  const writeJson = (key, value) => native.write({ key, value: JSON.stringify(value) })
  async function readIndex() {
    const saved = await native?.read({ key: 'library' })
    if (saved?.value) return hydrate(JSON.parse(saved.value).books, readJson)
    const { value } = await preferences.get({ key: INDEX_KEY })
    if (!value) return []
    const books = JSON.parse(value)
    if (Array.isArray(books.books)) return books.books
    if (!Array.isArray(books)) throw new Error('书架记录无效')
    return books
  }

  async function removals() { return native ? (await readJson('library'))?.removals || [] : [] }
  async function readTrash(){
    const index=native?await readJson('library'):JSON.parse((await preferences.get({key:INDEX_KEY})).value||'{}')
    return index?.trash||[]
  }
  function recycle(action='list',id){
    return serial(async()=>manageTrash({action,id,books:await readIndex(),trash:await readTrash(),write:writeIndex,
      erase:book=>files.deleteFile({path:bookPath(book),directory:Directory.Data})}))
  }
  async function writeIndex(books, removed, trash) {
    trash??=await readTrash()
    if (native) return commitBooks(books, readJson, writeJson, { trash, removals: removalLog(await removals(), books, removed) })
    await preferences.set({ key: INDEX_KEY, value: JSON.stringify({books,trash}) })
  }

  const restoring = new Map()
  async function finishRestore(commit) {
    return serial(async () => {
      const batch = [...restoring.values()]
      if (commit) {
        const books = await readIndex()
        if (batch.some(b => books.some(old => old.id === b.id || old.contentHash === b.contentHash))) throw Error('书架已变化')
        await writeIndex([...books, ...batch])
      } else {
        for (const b of batch) await files.deleteFile({ path: bookPath(b), directory: Directory.Data }).catch(() => {})
      }
      restoring.clear()
    })
  }
  async function importFile(file, synced = null, receive = null, restore = false, coverStyle = Math.floor(Math.random() * 9)) {
    const type = file.name.split('.').pop()?.toLowerCase()
    if (!['txt', 'pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz'].includes(type)) throw new Error('仅支持 TXT、PDF、EPUB、MOBI、AZW3、FB2 和 CBZ')
    if (!file.size || file.size > MAX_BOOK_BYTES) throw new Error('文件为空或超过 50 MB')
    if (!receive && type === 'pdf') {
      const header = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer())
      if (!header.includes('%PDF-')) throw new Error('PDF 文件格式无效')
    }

    return serial(async () => {
      if (synced && (!VALID_ID.test(synced.id) || synced.name !== file.name || synced.type !== type || synced.size !== file.size)) throw new Error('同步书籍记录无效')
      const book = { coverStyle, id: synced?.id || crypto.randomUUID(), name: file.name, type, size: file.size,
        createdAt: synced?.createdAt || Date.now(), lastOpenedAt: synced?.lastOpenedAt || 0,
        progress: synced?.progress || (type === 'txt' ? { offset: 0 } : { page: 1 }), encoding: synced?.encoding || 'auto' }
      const total = type === 'txt' ? 'textLength' : 'pageCount'
      if (Number.isSafeInteger(synced?.[total]) && synced[total] > 0) book[total] = synced[total]
      const path = bookPath(book)
      const saved=(await readTrash()).find(row=>row.id===book.id)
      if(saved){
        if(restore||!synced?.contentHash||saved.contentHash!==synced.contentHash)throw Error('请先从回收站恢复同名书籍')
        await writeIndex([...await readIndex(),{...saved,removedAt:undefined,progress:book.progress}],null,(await readTrash()).filter(row=>row.id!==book.id))
        return saved
      }
      if (restoring.has(book.id) || (await readIndex()).some(existing => existing.id === book.id)) throw new Error('书籍已在书架中')
      try {
        for (let start = 0; start < file.size; start += CHUNK_BYTES) {
          const bytes = receive ? await receive(start) : new Uint8Array(await file.slice(start, start + CHUNK_BYTES).arrayBuffer())
          if (start === 0 && type === 'pdf' && !new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw Error('PDF 文件格式无效')
          if (native) {
            await native.chunk({ path, offset: start, length: bytes.length, data: toBase64(bytes), last: start + bytes.length === file.size })
            continue
          }
          const options = { path, directory: Directory.Data, data: toBase64(bytes) }
          if (start === 0) await files.writeFile({ ...options, recursive: true })
          else await files.appendFile(options)
        }
        const books = await readIndex()
        if (native) {
          Object.assign(book, await native.digest({ path, size: book.size }))
          if (synced?.contentHash && book.contentHash !== synced.contentHash) throw Error('书籍校验失败')
          if ([...books, ...restoring.values()].some(b => b.contentHash === book.contentHash)) throw Error('书籍已在书架中')
        } else if (synced?.contentHash) book.contentHash = synced.contentHash
        if (restore) restoring.set(book.id, book)
        else await writeIndex([...books, book])
        return book
      } catch (error) {
        await files.deleteFile({ path, directory: Directory.Data }).catch(() => {})
        throw error
      }
    })
  }

  async function importSynced(book, bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== book?.size) throw new Error('同步文件不完整')
    return importFile(new File([bytes], book.name), book)
  }

  async function listBooks() {
    if (!native) return readIndex()
    return serial(async () => {
      const books = await readIndex()
      let changed = false
      for (const b of books) {
        if (b.contentHash || b.size > MAX_BOOK_BYTES) continue
        Object.assign(b, await native.digest({ path: bookPath(b), size: b.size }))
        changed = true
      }
      if (changed) await writeIndex(books)
      return books
    })
  }
  async function getBook(id) {
    if (!VALID_ID.test(id)) throw new Error('书籍 ID 无效')
    return (await readIndex()).find(book => book.id === id) || null
  }
  async function readBook(book) {
    const path = bookPath(book)
    const bytes = new Uint8Array(book.size)
    for (let offset = 0; offset < book.size; offset += CHUNK_BYTES) {
      const { data } = await files.readFile({ path, directory: Directory.Data, offset, length: Math.min(CHUNK_BYTES, book.size - offset) })
      if (typeof data !== 'string') throw new Error('书籍读取失败')
      const chunk = fromBase64(data)
      if (chunk.length !== Math.min(CHUNK_BYTES, book.size - offset)) throw new Error('书籍内容不完整')
      bytes.set(chunk, offset)
    }
    return bytes
  }
  async function pdfUrl(book) {
    if (book.type !== 'pdf') throw new Error('不是 PDF 文件')
    const { uri } = await files.getUri({ path: bookPath(book), directory: Directory.Data })
    return convertFileSrc(uri)
  }
  async function updateBook(book) {
    return serial(async () => {
      const books = await readIndex()
      const index = books.findIndex(item => item.id === book.id)
      if (index < 0) throw new Error('书籍不存在')
      books[index] = { ...book, revision: books[index].revision, progress: { ...book.progress } }
      await writeIndex(books)
      return books[index]
    })
  }
  async function removeBook(id, everywhere = false) {
    return serial(async () => {
      const books = await readIndex()
      const book = books.find(item => item.id === id)
      if (!book) return false
      await writeIndex(books.filter(item=>item.id!==id),{...book,everywhere},[...await readTrash(),{...book,removedAt:Date.now()}])
      return true
    })
  }
  const stream = native && {
    receive: (book, read) => importFile(book, book, read),
    read: async (book, offset, limit=CHUNK_BYTES) => fromBase64((await native.chunk({ path: bookPath(book), offset, length: Math.min(limit, book.size - offset) })).data)
  }
  return { recycle, finishRestore, removals, stream, importFile, importSynced, listBooks, getBook, readBook, pdfUrl, updateBook, removeBook }
}
