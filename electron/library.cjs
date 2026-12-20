const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { maxBookBytes: MAX_BYTES } = require('../shared/book-limits.json')

const { atomic, hashes } = require('./durable.cjs')
const TYPES = new Set(['txt', 'pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz'])

function validId(id) { return typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id) }
function locationFields(p) {
  return typeof p.cfi==='string' && p.cfi.startsWith('epubcfi(') && p.cfi.length<4096
    ? {cfi:p.cfi,quoteContext:typeof p.quoteContext==='string'?p.quoteContext.slice(0,160):''} : {}
}
function validTextAnchor(anchor) {
  return anchor && Number.isSafeInteger(anchor.start) && anchor.start >= 0 &&
    Number.isFinite(anchor.y) && Math.abs(anchor.y) < 100_000 &&
    Number.isFinite(anchor.lineHeight) && anchor.lineHeight > 0 && anchor.lineHeight < 1_000
}
function publicBook(book) { return { ...book, progress: { ...book.progress } } }

function createLibrary(root) {
  const folder = path.join(root, 'books')
  const index = path.join(root, 'library.json')
  let pending = Promise.resolve()
  const serial = job => {
    const result = pending.then(job)
    pending = result.catch(() => {})
    return result
  }
  const readJson = async key => JSON.parse(await fs.readFile(path.join(root, key + '.json'), 'utf8'))
  const writeJson = (key, value) => atomic(path.join(root, key + '.json'), JSON.stringify(value))
  async function readIndex() {
    try {
      const value = JSON.parse(await fs.readFile(index, 'utf8'))
      if (!Array.isArray(value.books)) throw new Error('书架记录无效')
      const { hydrate } = await import('../shared/index.mjs')
      return hydrate(value.books, readJson)
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
  }
  async function removals() {
    try { return (await readJson('library')).removals || [] }
    catch (error) { if (error.code === 'ENOENT') return []; throw error }
  }
  async function readTrash(){
    try { return (await readJson('library')).trash || [] }
    catch(error){if(error.code==='ENOENT')return [];throw error}
  }
  async function recycle(action='list',id){
    return serial(async()=>{
      const { manageTrash }=await import('../shared/index.mjs')
      return manageTrash({action,id,books:await readIndex(),trash:await readTrash(),write:writeIndex,
        erase:book=>{
          if(!validId(book.id)||!TYPES.has(book.type))throw Error('书目无效')
          return fs.rm(path.join(folder,book.id+'.'+book.type),{force:true})
        }})
    })
  }
  async function writeIndex(books, removed, trash) {
    await fs.mkdir(root, { recursive: true })
    const { commitBooks, removalLog } = await import('../shared/index.mjs')
    await commitBooks(books, readJson, writeJson, { trash:trash??await readTrash(), removals: removalLog(await removals(), books, removed) })
  }
  async function getBook(id) {
    if (!validId(id)) throw new Error('书籍 ID 无效')
    return (await readIndex()).find(book => book.id === id) || null
  }
  async function importPaths(paths, expectedHash, coverStyle) {
    if (!Array.isArray(paths) || paths.length > 50) throw new Error('一次最多导入 50 个文件')
    return serial(async () => {
      const books = await readIndex()
      const imported = []
      const errors = []
      await fs.mkdir(folder, { recursive: true })
      for (const source of paths) {
        try {
          if (typeof source !== 'string') throw new Error('文件路径无效')
          const name = path.basename(source)
          const type = path.extname(name).slice(1).toLowerCase()
          if (!TYPES.has(type)) throw new Error('仅支持 TXT、PDF、EPUB、MOBI、AZW3、FB2 和 CBZ')
          const info = await fs.stat(source)
          if (!info.isFile() || !info.size || info.size > MAX_BYTES) throw new Error('文件为空或超过 50 MB')
          if (type === 'pdf') {
            const handle = await fs.open(source, 'r')
            try {
              const header = Buffer.alloc(Math.min(info.size, 1024))
              await handle.read(header, 0, header.length, 0)
              if (!header.includes(Buffer.from('%PDF-'))) throw new Error('PDF 文件格式无效')
            } finally { await handle.close() }
          }
          const id = randomUUID()
          const target = path.join(folder, `${id}.${type}`)
          await fs.copyFile(source, target)
          const digest = await hashes(target, type === 'txt')
          if ((await fs.stat(target)).size !== info.size || expectedHash && digest.contentHash !== expectedHash) {
            await fs.rm(target)
            throw Error('文件内容已变化')
          }
          if (books.some(b => b.contentHash === digest.contentHash)) {
            await fs.rm(target)
            throw Error('内容已在书架中')
          }
          const book = { ...digest, id, name, type, coverStyle: Number.isInteger(coverStyle) && coverStyle >= 0 && coverStyle < 9 ? coverStyle : require("node:crypto").randomInt(9), size: info.size, createdAt: Date.now(), lastOpenedAt: 0, progress: type === 'txt' ? { offset: 0 } : { page: 1 }, encoding: 'auto' }
          books.push(book)
          imported.push(publicBook(book))
        } catch (error) { errors.push(`${path.basename(String(source))}：${error.message}`) }
      }
      if (imported.length) await writeIndex(books)
      return { imported, errors }
    })
  }
  async function readBook(id) {
    const book = await getBook(id)
    if (!book) throw new Error('书籍不存在')
    return fs.readFile(path.join(folder, `${book.id}.${book.type}`))
  }
  async function readBookChunk(id, offset, length) {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 || length > 1024 * 1024) throw new Error('读取范围无效')
    const book = await getBook(id)
    if (!book || book.size > MAX_BYTES || offset >= book.size) throw new Error('书籍无法同步')
    const handle = await fs.open(path.join(folder, `${book.id}.${book.type}`), 'r')
    try {
      const bytes = Buffer.alloc(Math.min(length, book.size - offset))
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, offset)
      if (bytesRead !== bytes.length) throw new Error('书籍内容不完整')
      return bytes
    } finally { await handle.close() }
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
        for (const b of batch) await fs.rm(path.join(folder, b.id + '.' + b.type), { force: true })
      }
      restoring.clear()
    })
  }
  async function importSyncedBook(incoming, bytes, staged = null, restore = false) {
    let size = bytes?.length
    if (staged) {
      const handle = await fs.open(staged, 'r')
      try {
        size = (await handle.stat()).size
        bytes = Buffer.alloc(Math.min(1024, size))
        await handle.read(bytes)
      } finally { await handle.close() }
    }
    if (!incoming || !validId(incoming.id) || typeof incoming.name !== 'string' || incoming.name !== path.basename(incoming.name) || incoming.name.length > 255) throw new Error('同步书籍记录无效')
    const type = path.extname(incoming.name).slice(1).toLowerCase()
    if (!TYPES.has(type) || incoming.type !== type || !Buffer.isBuffer(bytes) || size < 1 || size > MAX_BYTES || size !== incoming.size) throw new Error('同步文件无效')
    if (type === 'pdf' && !bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'))) throw new Error('PDF 文件格式无效')
    const position = type === 'txt' ? incoming.progress?.offset : incoming.progress?.page
    if (!Number.isSafeInteger(position) || position < (type === 'txt' ? 0 : 1)) throw new Error('同步阅读位置无效')
    return serial(async () => {
      const books = await readIndex()
      const saved=(await readTrash()).find(row=>row.id===incoming.id)
      if(saved){
        if(restore||!incoming.contentHash||saved.contentHash!==incoming.contentHash)throw Error('请先从回收站恢复同名书籍')
        await writeIndex([...books, {...saved,removedAt:undefined,progress:incoming.progress}],null,(await readTrash()).filter(row=>row.id!==saved.id))
        return saved
      }
      if (restoring.has(incoming.id) || books.some(book => book.id === incoming.id)) throw new Error('书籍已在书架中')
      await fs.mkdir(folder, { recursive: true })
      const target = path.join(folder, `${incoming.id}.${type}`)
      const temporary = `${target}.${randomUUID()}.tmp`
      const book = { id: incoming.id, name: incoming.name, type, size,
        createdAt: Number.isSafeInteger(incoming.createdAt) && incoming.createdAt > 0 ? incoming.createdAt : Date.now(),
        lastOpenedAt: Number.isSafeInteger(incoming.lastOpenedAt) && incoming.lastOpenedAt >= 0 ? incoming.lastOpenedAt : 0,
        progress: type === 'txt' ? { offset: position } : { page: position,...locationFields(incoming.progress) },
        encoding: ['auto', 'utf-8', 'gb18030'].includes(incoming.encoding) ? incoming.encoding : 'auto' }
      const total = type === 'txt' ? 'textLength' : 'pageCount'
      if (Number.isSafeInteger(incoming[total]) && incoming[total] > 0) book[total] = incoming[total]
      try {
        if (staged) await fs.rename(staged, temporary)
        else await atomic(temporary, bytes, false)
        Object.assign(book, await hashes(temporary, type === 'txt'))
        if (incoming.contentHash && incoming.contentHash !== book.contentHash) throw Error('同步正文校验失败')
        if ([...books, ...restoring.values()].some(b => b.contentHash === book.contentHash)) throw Error('书籍已在书架中')
        await fs.rename(temporary, target)
        if (restore) restoring.set(book.id, book)
        else await writeIndex([...books, book])
        return publicBook(book)
      } catch (error) {
        await fs.rm(temporary, { force: true }).catch(() => {})
        await fs.rm(target, { force: true }).catch(() => {})
        throw error
      }
    })
  }
  async function updateBook(id, patch, expected = null) {
    if (!validId(id) || !patch || typeof patch !== 'object') throw new Error('阅读记录无效')
    return serial(async () => {
      const books = await readIndex()
      const book = books.find(item => item.id === id)
      if (!book) throw new Error('书籍不存在')
      if (expected) {
        if (book.size > MAX_BYTES) throw new Error('书籍无法同步')
        const txt = book.type === 'txt'
        if (txt ? expected.offset !== book.progress.offset || expected.encoding !== (book.encoding || 'auto')
          : expected.page !== book.progress.page || expected.cfi !== book.progress.cfi) return null
        if (!patch.progress) return publicBook(book)
        if (txt && patch.progress.offset > book.size) throw new Error('阅读位置无效')
      }
      if (patch.coverStyle !== undefined) {
        if (!Number.isInteger(patch.coverStyle) || patch.coverStyle < 0 || patch.coverStyle > 8) throw Error('封面编号无效')
        book.coverStyle = patch.coverStyle
        book.preferBinding = true
      }
      if (patch.progress) {
        const key = book.type === 'txt' ? 'offset' : 'page'
        const value = patch.progress[key]
        if (!Number.isSafeInteger(value) || value < (key === 'page' ? 1 : 0)) throw new Error('阅读位置无效')
        if (book.type === 'txt' && patch.progress.anchor != null && !validTextAnchor(patch.progress.anchor)) throw new Error('阅读位置无效')
        book.progress = book.type === 'txt'
          ? { offset: value, ...(patch.progress.anchor ? { anchor: { start: patch.progress.anchor.start, y: patch.progress.anchor.y, lineHeight: patch.progress.anchor.lineHeight } } : {}) }
          : { page: value, ...(book.type==='pdf'?{}:locationFields(patch.progress)) }
        if (Number.isFinite(patch.progress.visible)) book.progress.visible = patch.progress.visible
      }
      if (patch.encoding !== undefined) {
        if (book.type !== 'txt' || !['auto', 'utf-8', 'gb18030'].includes(patch.encoding)) throw new Error('编码无效')
        book.encoding = patch.encoding
      }
      for (const key of ['textLength', 'pageCount', 'lastOpenedAt']) {
        if (patch[key] !== undefined) {
          if (!Number.isSafeInteger(patch[key]) || patch[key] < 0) throw new Error(`${key} 无效`)
          book[key] = patch[key]
        }
      }
      await writeIndex(books)
      return publicBook(book)
    })
  }
  async function removeBook(id, everywhere = false, expected = null) {
    if (!validId(id)) throw new Error('书籍 ID 无效')
    return serial(async () => {
      const books = await readIndex()
      const book = books.find(item => item.id === id)
      if (!book) return false
      if (expected && (expected.contentHash !== book.contentHash || expected.revision !== book.revision)) return false
      await writeIndex(books.filter(item=>item.id!==id),{...book,everywhere},[...await readTrash(),{...book,removedAt:Date.now()}])
      return true
    })
  }
  async function listBooks() {
    const rows = await readIndex()
    if (!rows.some(b => !b.contentHash && b.size <= MAX_BYTES)) return rows
    return serial(async () => {
      const books = await readIndex()
      for (const b of books) {
        if (b.contentHash || b.size > MAX_BYTES) continue
        if (!validId(b.id) || !TYPES.has(b.type)) throw Error('书目无效')
        Object.assign(b, await hashes(path.join(folder, b.id + '.' + b.type), b.type === 'txt'))
      }
      await writeIndex(books)
      return readIndex()
    })
  }
  return { recycle, finishRestore, removals, listBooks, getBook, importPaths, importSyncedBook, readBook, readBookChunk, updateBook, removeBook, flush: () => pending }
}

module.exports = { createLibrary, MAX_BYTES }
