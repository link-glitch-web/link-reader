import { shuffledCovers } from './shelf.js'
import { hashBlob } from './range-file.js'
import { decodeText, importSizeError } from './reader-utils.js'

const formats = new Set(['txt', 'pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz'])

export async function validateDocument(file, type, pdfjs) {
  if (type === 'txt') {
    const text = decodeText(await file.slice(0, 32768).arrayBuffer())
    if ((!text.trim() && file.size <= 32768) || /\u0000/.test(text)) throw Error()
    return
  }
  if (type === 'pdf') {
    const range = new pdfjs.PDFDataRangeTransport(file.size, new Uint8Array(), true)
    let stopped = false
    let rejectRead
    const failure = new Promise((_, reject) => { rejectRead = reject })
    range.requestDataRange = async (begin, end) => {
      try {
        const bytes = new Uint8Array(await file.slice(begin, end).arrayBuffer())
        if (bytes.length !== end - begin) throw Error()
        if (!stopped) range.onDataRange(begin, bytes)
      } catch (error) { rejectRead(error) }
    }
    const task = pdfjs.getDocument({ range, disableStream: true, disableAutoFetch: true, stopAtErrors: true })
    try {
      const document = await Promise.race([task.promise, failure])
      for (const number of new Set([1, Math.ceil(document.numPages / 2), document.numPages])) {
        const page = await Promise.race([document.getPage(number), failure])
        page.cleanup()
      }
    } finally { stopped = true; await task.destroy() }
    return
  }
  if (type === 'fb2') {
    const source = decodeText(await file.arrayBuffer())
    const xml = new DOMParser().parseFromString(source, 'text/xml')
    if (xml.documentElement.localName !== 'FictionBook' || xml.querySelector('parsererror') || !xml.querySelector('body')) throw Error()
  }
  const { makeBook } = await import('foliate-js/view.js')
  const book = await makeBook({ name: file.name.toLowerCase(), size: file.size, type: '', slice: file.slice.bind(file), arrayBuffer: file.arrayBuffer.bind(file), text: file.text.bind(file) })
  try {
    const count = book.sections?.length
    if (!count) throw Error()
    for (const index of new Set([0, Math.floor(count / 2), count - 1])) {
      const section = book.sections[index]
      if (!await section.load()) throw Error()
      section.unload?.()
    }
  } finally { book.destroy?.() }
}

export async function importDocuments(entries, { existing, load, validate, save, progress, legacyHash }) {
  const covers = shuffledCovers()
  let style = covers.next().value
  const hashes = new Set(existing.map(book => book.contentHash).filter(Boolean))
  const legacy = existing.filter(book => !book.contentHash).map(book => ({ ...book }))
  const result = { imported: [], duplicates: 0, failures: [] }
  for (const [index, entry] of entries.entries()) {
    await progress(index + 1, entries.length)
    let reason = '文件无法读取'
    try {
      const type = entry.name.split('.').at(-1)?.toLowerCase()
      if (!formats.has(type)) {
        result.failures.push({ name: entry.name, reason: '不支持这种文件格式' })
        continue
      }
      const selectionError = entry.size == null ? null : importSizeError(entry.size)
      if (selectionError) {
        result.failures.push({ name: entry.name, reason: selectionError })
        continue
      }
      const file = await load(entry)
      const sizeError = importSizeError(file.size)
      if (sizeError) {
        result.failures.push({ name: entry.name, reason: sizeError })
        continue
      }
      const hash = await hashBlob(file)
      for (const book of legacy) {
        if (hashes.has(hash)) break
        if (book.size !== file.size || !legacyHash || book.contentHash) continue
        // A legacy filename alone cannot distinguish two editions of equal length.
        const digest = await legacyHash(book).catch(() => null)
        if (digest) {
          hashes.add(digest)
          book.contentHash = digest
        }
      }
      if (hashes.has(hash)) {
        result.duplicates++
        continue
      }
      reason = '文件已损坏或无法打开'
      await validate(file, type)
      reason = '保存失败，请检查剩余空间'
      const id = await save(file, type, hash, entry, style)
      style = covers.next().value
      result.imported.push(id)
      hashes.add(hash)
    } catch (error) {
      if (error.code === 'duplicate') result.duplicates++
      else result.failures.push({ name: entry.name, reason: error.code === 'input' ? error.message : reason })
    }
  }
  return result
}
