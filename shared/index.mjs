function stateKey(hash) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('书籍摘要无效')
  return 'books/' + hash + '/state'
}
export async function hydrate(rows, read) {
  const books = []
  for (const row of rows) {
    if (!row.revision) { books.push(row); continue }
    const states = await read(stateKey(row.contentHash))
    const state = states?.[row.revision]
    if (!state || state.id !== row.id) throw Error('书籍状态缺失')
    books.push({ ...row, ...state })
  }
  return books
}

// Publish the index last, preserving its previous revision during staging.
export function removalLog(previous = [], books, removed) {
  const live = new Set(books.map(b => b.contentHash || b.id))
  const log = previous.filter(entry => !live.has(entry.hash))
  if (removed) log.push({ hash: removed.contentHash || removed.id, opId: crypto.randomUUID(),
    clock: Math.max(Date.now(), (previous.at(-1)?.clock || 0) + 1),
    kind: removed.everywhere ? 'tombstone' : 'localExcluded' })
  return log
}

export async function commitBooks(books, read, write, extra = {}) {
  const rows = []
  const counts = new Map()
  for (const b of books) counts.set(b.contentHash, (counts.get(b.contentHash) || 0) + 1)
  for (const book of books) {
    const { progress, encoding, textLength, pageCount, revision, ...row } = book
    if (!book.contentHash || counts.get(book.contentHash) > 1) {
      rows.push({ ...row, progress, encoding, textLength, pageCount })
      continue
    }
    const key = stateKey(book.contentHash)
    const old = revision && (await read(key))?.[revision]
    const state = { id: book.id, progress, encoding, textLength, pageCount }
    if (old && JSON.stringify(old) === JSON.stringify(state)) row.revision = revision
    else {
      row.revision = crypto.randomUUID()
      await write(key, { ...(old && { [revision]: old }), [row.revision]: state })
    }
    const total = textLength || pageCount
    row.progressRatio = total ? Math.min(1, (progress.offset ?? progress.page) / total) : 0
    rows.push(row)
  }
  await write('library', { version: 3, books: rows, ...extra })
}

export const retention = 7 * 86400000

// Commit the live index and recycle list together. Files keep their original paths.
export async function manageTrash({action,id,books,trash,write,erase,now=Date.now()}) {
  if(!['list','restore','delete','empty'].includes(action))throw Error('未知回收站操作')
  const keep=[],expired=[]
  for(const row of trash){
    if(books.some(b=>b.id===row.id))throw Error('书籍已在书架中')
    if(now-row.removedAt>=retention || action==='empty'||action==='delete'&&row.id===id)expired.push(row)
    else if(action==='restore'&&row.id===id){
      if(row.contentHash&&books.some(b=>b.contentHash===row.contentHash))throw Error('书架已有相同内容')
      const {removedAt,...book}=row
      books.push(book)
    }else keep.push(row)
  }
  if(keep.length!==trash.length){
    await write(books,null,keep)
    for(const row of expired)await erase(row)
  }
  return keep.map(({id,name,removedAt})=>({id,name,removedAt}))
}
