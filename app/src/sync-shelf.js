import { MAX_BOOK_BYTES } from './reader-utils.js'

// Only portable content coordinates participate in the common baseline.
export function position(book) {
  const txt = book.type === 'txt'
  const value = txt ? book.progress.offset : book.progress.page
  if (!Number.isSafeInteger(value) || value < (txt ? 0 : 1) ||
      (txt && value > book.size) || (!txt && !['pdf','epub','mobi','azw3','fb2','cbz'].includes(book.type))) throw new Error('阅读位置无效')
  const encoding = book.encoding || 'auto'
  if (txt && !['auto', 'utf-8', 'gb18030'].includes(encoding)) throw new Error('编码无效')
  return txt ? { offset: value, encoding } : { page: value,...(book.progress.cfi ? { cfi:book.progress.cfi,quoteContext:book.progress.quoteContext || '' } : {}) }
}

function equal(a, b) {
  return a && b && a.page === b.page && a.cfi===b.cfi && a.offset === b.offset && a.encoding === b.encoding
}

export function direction(phone, pc, base) {
  if (equal(phone, pc)) return 'same'
  if (equal(base, pc)) return 'phone'
  if (equal(base, phone)) return 'pc'
  return 'conflict'
}

function portable(book) {
  const { id, type, name, size, createdAt, lastOpenedAt } = book
  const { encoding, ...progress } = position(book)
  const copy = { id, type, name, size, createdAt, lastOpenedAt, encoding: encoding || 'auto', progress }
  if (book.contentHash) copy.contentHash = book.contentHash
  const key = type === 'txt' ? 'textLength' : 'pageCount'
  if (Number.isSafeInteger(book[key]) && book[key] > 0) copy[key] = book[key]
  return copy
}

export async function syncShelf({ store, client, history, choose, report, backupPosition }) {
  const remote = new Map((await client.list()).map(book => [book.id, book]))
  const local = new Map((await store.listBooks()).map(book => [book.id, book]))
  const excluded = await store.removals?.() || []
  const removed = client.removals?.() || []
  const byHash = new Map([...remote.values()].filter(b => b.contentHash).map(b => [b.contentHash, b]))
  for (const phone of local.values()) {
    const pc = byHash.get(phone.contentHash)
    if (pc && pc.id !== phone.id && !remote.has(phone.id) && !local.has(pc.id)) {
      remote.delete(pc.id)
      remote.set(phone.id, pc)
    }
  }
  const result = { downloaded: 0, uploaded: 0, updated: 0, pending: 0, errors: [] }
  for (const id of new Set([...remote.keys(), ...local.keys()])) {
    const pc = remote.get(id)
    const phone = local.get(id)
    const book = phone || pc
    if (book.size > MAX_BOOK_BYTES) { result.pending++; continue }
    try {
      report(book.name)
      const base = history.get(id)
      if (!pc || !phone) {
        // A previously shared copy was removed. Never recreate it silently.
        const deletion = (phone ? removed : excluded).find(entry => entry.hash === (book.contentHash || id))
        if (deletion || base) {
          const action = await choose(deletion?.kind === 'tombstone' ? 'delete' : 'restore', phone, pc)
          if (action === 'delete' && deletion?.kind === 'tombstone') {
            const ok = phone ? await store.removeBook(id, true) : (await client.remove(pc)).ok
            if (!ok) throw Error('书籍已变化，请重试')
            continue
          }
          if (action !== 'restore') { result.pending++; continue }
        }
        const copy = portable(book)
        if (pc) {
          if (store.stream) await client.download(pc, read => store.stream.receive(copy, read))
          else await store.importSynced(copy, await client.download(pc))
          result.downloaded++
        } else {
          await client.upload(copy, store.stream ? offset => store.stream.read(phone, offset) : await store.readBook(phone))
          result.uploaded++
        }
        history.set('remote-' + id, copy.id)
        history.set(id, position(copy))
        continue
      }
      if ((pc.contentHash && phone.contentHash && pc.contentHash !== phone.contentHash) || pc.type !== phone.type || pc.size !== phone.size) throw new Error('两端文件不一致')
      history.set('remote-' + id, pc.id)
      const a = position(phone)
      const b = position(pc)
      let action = direction(a, b, base)
      if (action === 'conflict') {
        action = await choose('position', phone, pc)
        if (['phone', 'pc'].includes(action)) await backupPosition?.(id, action === 'phone' ? b : a)
      }
      if (action === 'same') {
        if (!equal(a, base)) history.set(id, a)
        continue
      }
      if (!['phone', 'pc'].includes(action)) { result.pending++; continue }
      const response = await client.compareProgress(pc.id, b, action === 'phone' ? a : null, phone)
      if (!response.ok) throw new Error(response.busy ? '请在电脑上返回书架后重试' : '电脑位置已变化，请重新同步')
      if (action === 'pc') {
        const { progress, encoding } = portable(pc)
        const updated = { ...phone, progress, encoding, lastOpenedAt: pc.lastOpenedAt }
        for (const key of ['textLength', 'pageCount']) {
          if (Number.isSafeInteger(pc[key]) && pc[key] > 0) updated[key] = pc[key]
        }
        await store.updateBook(updated)
      }
      // Commit only after the receiver persists. Lost replies converge on "same".
      history.set(id, action === 'phone' ? a : b)
      result.updated++
    } catch (error) {
      result.errors.push('《' + book.name + '》' + error.message)
      if (error.name === 'TimeoutError' || error.name === 'TypeError') break
    }
  }
  return result
}
