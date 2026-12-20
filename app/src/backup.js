import { mergeTime } from './reading-time.js'
import { mergeAnnotations,validItems,bookmarkItems } from './annotations.js'
import { records, flushRecords, annotations, replaceAnnotations, bindBooks } from './private-records.js'
import { options, applyOptions, marks, validateMarks } from './navigation.js'
import { MAX_BOOK_BYTES } from './reader-utils.js'

async function hash(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}
export async function pack(books, read, annotations, settings, reading) {
  const entries = [], parts = []
  for (const book of books) {
    if (book.size > MAX_BOOK_BYTES) continue
    const bytes = await read(book)
    if (bytes.length !== book.size) throw Error('文件长度不符')
    const digest = await hash(bytes)
    if (book.contentHash && digest !== book.contentHash) throw Error('正文与书架摘要不符')
    entries.push({ book: { ...book, blob: undefined }, digest, ...annotations(book.id) })
    parts.push(new Blob([bytes]))
  }
  const header = new TextEncoder().encode(JSON.stringify({ version: 2, settings, entries, reading }))
  if (header.length > 16 * 1024 * 1024) throw Error('书目过大')
  const prefix = new TextEncoder().encode('LINK02' + String(header.length).padStart(8,'0') + await hash(header))
  const { ZipWriter, BlobWriter, BlobReader } = await import('@zip.js/zip.js')
  const zip = new ZipWriter(new BlobWriter(), { level: 0, useWebWorkers: false })
  await zip.add('manifest.link', new BlobReader(new Blob([prefix, header])))
  for (let i = 0; i < entries.length; i++) {
    await zip.add('books/' + entries[i].book.id, new BlobReader(new Blob([parts[i]])))
  }
  return zip.close()
}
export async function unpack(file) {
  if (await file.slice(0, 2).text() === 'PK') {
    const { ZipReader, BlobReader, BlobWriter } = await import('@zip.js/zip.js')
    const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false })
    try {
      const parts = []
      for await (const entry of reader.getEntriesGenerator()) {
        const valid = parts.length ? /^books\/[a-f0-9-]{36}$/.test(entry.filename) : entry.filename === 'manifest.link'
        if (entry.directory !== false || !valid || entry.compressionMethod !== 0 || entry.encrypted || entry.uncompressedSize > MAX_BOOK_BYTES) throw Error()
        parts.push(await entry.getData(new BlobWriter(), { checkSignature: true }))
      }
      file = new Blob(parts)
    } catch { throw Error('备份目录损坏') }
    finally { await reader.close() }
  }
  const prefix = await file.slice(0,78).text()
  const length = Number(prefix.slice(6,14))
  if (!/^LINK02\d{8}[0-9a-f]{64}$/.test(prefix) || length > 16 * 1024 * 1024) throw Error('备份格式无效')
  const header = await file.slice(78, 78 + length).arrayBuffer()
  if (await hash(header) !== prefix.slice(14)) throw Error('备份目录损坏')
  const { version, entries, settings, reading } = JSON.parse(new TextDecoder().decode(header))
  if (version !== 2 || !Array.isArray(entries)) throw Error('备份版本不支持')
  let offset = 78 + length
  const seen = new Set()
  for (const entry of entries) {
    const b = entry.book
    const pos = b.type === 'txt' ? b.progress.offset : b.progress.page
    if (!/^[a-f0-9-]{36}$/.test(b.id) || seen.has(b.id) || !['txt','pdf','epub','mobi','azw3','fb2','cbz'].includes(b.type) ||
        typeof b.name !== 'string' || /[\\/]/.test(b.name) || !b.name.toLowerCase().endsWith('.' + b.type) ||
        !Number.isSafeInteger(pos) || pos < (b.type === 'txt' ? 0 : 1) ||
        !Number.isSafeInteger(b.size) || b.size <= 0 || b.size > MAX_BOOK_BYTES) throw Error('书目无效')
    seen.add(b.id)
    entry.marks = validateMarks(entry.marks)
    entry.annotations=validItems(entry.annotations ?? bookmarkItems(entry.marks,[],entry.digest,b.type).concat(entry.notes||[]),entry.digest)
    entry.data = file.slice(offset, offset + b.size)
    offset += b.size
    if (entry.data.size !== b.size || await hash(await entry.data.arrayBuffer()) !== entry.digest) throw Error('备份正文损坏')
  }
  if (offset !== file.size) throw Error('备份不完整')
  return { entries, settings, ...(reading!==undefined && {reading:mergeTime(reading).parts}) }
}

export function backup({ clock, finish, list, read, restore, android, refresh }) {
  /** @typedef {{backupPanel: HTMLDialogElement, saveBackup: HTMLButtonElement, loadBackup: HTMLButtonElement, mergeBackup: HTMLInputElement, backupFile: HTMLInputElement}} BackupControls */
  /** @template {string} K
   * @param {K} id */
  const $ = id => /** @type {K extends keyof BackupControls ? BackupControls[K] : HTMLElement} */ (document.getElementById(id))
  const status = $('backupStatus')
  const dialog = $('backupPanel')
  $('backupOpen').onclick = () => dialog.showModal()
  async function run(fn) {
    $('saveBackup').disabled = $('loadBackup').disabled = true
    try { await fn() } catch (error) { status.textContent = '操作未完成：' + error.message }
    finally { $('saveBackup').disabled = $('loadBackup').disabled = false }
  }
  $('saveBackup').onclick = () => run(async () => {
    status.textContent = '正在校验并打包…'
    const books = await list()
    const skipped = books.filter(b => b.size > MAX_BOOK_BYTES).length
    if (skipped && !confirm('有 ' + skipped + ' 本超过 50 MB 的旧书需单独保存。继续备份其他书？')) { status.textContent = '已取消'; return }
    const blob = await pack(books, read, id => ({ annotations:annotations(id), marks: marks(id), notes: JSON.parse(records.getItem('notes:' + id) || '[]'), alias: records.getItem('alias:' + id) }), options(records), clock.snapshot())
    await flushRecords()
    const name = 'Link-' + Date.now() + '.link'
    if (android) {
      const { Filesystem, Directory } = await import('@capacitor/filesystem')
      const { registerPlugin } = await import('@capacitor/core')
      const path = 'link-export.tmp'
      try {
        for (let i = 0; i < blob.size; i += 524288) {
          const bytes = new Uint8Array(await blob.slice(i, i + 524288).arrayBuffer())
          let data = ''
          for (let j = 0; j < bytes.length; j += 8192) data += String.fromCharCode(...bytes.subarray(j, j+8192))
          await Filesystem[i ? 'appendFile' : 'writeFile']({ path, directory: Directory.Cache, data: btoa(data) })
        }
        await registerPlugin('LocalBackup').save({ name })
      } finally { await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => {}) }
    } else {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    }
    status.textContent = '已生成备份，含 ' + (books.length - skipped) + ' 本书。请核对保存位置。'
  })
  $('loadBackup').onclick = () => $('backupFile').click()
  $('backupFile').onchange = e => {
    const input = /** @type {HTMLInputElement} */ (e.target)
    const file = input.files[0]
    input.value = ''
    if (!file) return
    run(async () => {
      status.textContent = '正在校验备份…'
      const { entries, settings, reading } = await unpack(file)
      if(reading)mergeTime(clock.snapshot(),reading)
      const current = await list()
      const existing = new Set(current.map(b => b.id))
      const hashes = new Set(current.map(b => b.contentHash))
      const fresh = entries.filter(e => !existing.has(e.book.id) && !hashes.has(e.digest))
      const merge=$('mergeBackup').checked
      if (!confirm('将恢复 ' + fresh.length + ' 本书和排版设置，'+(reading?'合并阅读时长和热力图，':'')+(merge?'合并同书批注，已有 ':'跳过 ') + (entries.length-fresh.length) + ' 本已有书，继续？')) { status.textContent = '已取消'; return }
      try {
        for (const { book, digest, data } of fresh) await restore({ ...book, contentHash: digest }, data)
        await finish?.(true)
        const books=await list()
        await bindBooks(books)
        for(const entry of entries) {
          const target=books.find(b=>b.contentHash===entry.digest)
          if(!target || !annotations(target.id) || !merge && !fresh.includes(entry)) continue
          replaceAnnotations(target.id,mergeAnnotations(annotations(target.id),entry.annotations))
          if(fresh.includes(entry) && typeof entry.alias==='string') records.setItem('alias:'+target.id,entry.alias.slice(0,100))
        }
        if(reading) clock.merge(reading)
        await flushRecords()
        applyOptions(records, settings)
        status.textContent = '恢复完成，重新打开应用后设置生效。'
      } catch (error) {
        await finish?.(false)
        throw error
      } finally { await refresh() }
    })
  }
}
