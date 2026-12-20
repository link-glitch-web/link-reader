const http = require('node:http')
const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { MAX_BYTES } = require('./library.cjs')

const MAX_PACKET = 2 * 1024 * 1024

async function createSyncServer(library, root, port = 17858, hooks = {}) {
  const { openSync, sealSync, newSyncSecret } = await import('../shared/sync-crypto.mjs')
  const { ephemeral } = await import('../shared/pair.mjs')
  const vault = hooks.vault
  const file = path.join(root, 'sync-key.bin')
  const secret = newSyncSecret()
  const keys = vault ? [] : [secret]
  if (vault) {
    if (!vault.isEncryptionAvailable()) throw Error('系统密钥库不可用')
    try { keys.push(...JSON.parse(vault.decryptString(await fs.readFile(file)))) }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    await fs.rm(path.join(root, 'sync-secret.txt'), { force: true })
  }
  const pin = require('node:crypto').randomInt(1000000).toString().padStart(6, '0')
  const expires = Date.now() + 300000
  let attempts = 0, paired = false
  async function authenticate(packet) {
    if (vault && !paired && attempts < 5 && Date.now() < expires) {
      let hello
      try { hello = await openSync(secret, packet) } catch {}
      if (hello) {
        if (hello.op !== 'pair' || hello.pin !== pin || keys.length >= 16) {
          attempts++
          throw Error('配对失败')
        }
        if (paired) throw Error('配对已使用')
        paired = true
        const local = await ephemeral()
        const key = await local.derive(hello.publicKey, secret)
        await require('./durable.cjs').atomic(file, vault.encryptString(JSON.stringify([...keys, key])), false)
        keys.push(key)
        return { key: secret, message: { op: 'paired', publicKey: local.publicKey } }
      }
    }
    for (const key of keys) {
      try { return { key, message: await openSync(key, packet) } } catch {}
    }
    throw Error('配对已失效')
  }
  const { receiver } = await import('../shared/annotation-transfer.mjs')
  const receive = receiver(payload=>hooks.exchange(payload))
  const uploads = new Map()
  const server = http.createServer(async (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', 'https://localhost')
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return }
    if (request.method !== 'POST' || request.url !== '/v1/sync') { response.writeHead(404); response.end(); return }
    try {
      const parts = []
      let size = 0
      for await (const part of request) {
        size += part.length
        if (size > MAX_PACKET) { response.writeHead(413); response.end(); return }
        parts.push(part)
      }
      let message, key
      try { ({ message, key } = await authenticate(JSON.parse(Buffer.concat(parts).toString('utf8')))) }
      catch { response.writeHead(401); response.end(); return }
      hooks.activity?.()
      const upload = uploads.get(key)
      let result
      if (message.op === 'paired') result = { publicKey: message.publicKey }
      else if (message.op === 'status') result = { ok: true, version: 1 }
      else if (message.op === 'annotation') result = await receive(key,message)
      else if (message.op === 'extras') result = await hooks.exchange(message.payload)
      else if (message.op === 'list') result = { annotationDelta: 1, annotationSync: 1, progressSync: 1, removals: await library.removals(), books: (await library.listBooks()).filter(book => book.size <= MAX_BYTES) }
      else if (message.op === 'remove') {
        const { id, expected } = message
        const ok = !!expected?.contentHash && !hooks.isReading?.(id) && await library.removeBook(id, true, expected)
        result = { ok }
        if (ok) hooks.changed?.()
      }
      else if (message.op === 'progress') {
        const { id, expected, next } = message
        if (!expected || typeof expected !== 'object') throw new Error('缺少同步基线')
        if (hooks.isReading?.(id)) result = { ok: false, busy: true }
        else {
          const patch = {}
          if (next !== null) {
            const txt = expected.offset !== undefined
            patch.progress = txt ? { offset: next.offset } : { page: next.page,cfi:next.cfi,quoteContext:next.quoteContext }
            if (txt) {
              if (!next.encoding) throw new Error('缺少编码')
              patch.encoding = next.encoding
              patch.textLength = message.textLength
            } else patch.pageCount = message.pageCount
            patch.lastOpenedAt = message.lastOpenedAt
          }
          const saved = await library.updateBook(id, patch, expected)
          result = { ok: Boolean(saved) }
          if (saved && next) hooks.changed?.()
        }
      }
      else if (message.op === 'read') {
        const bytes = await library.readBookChunk(message.id, message.offset, message.length)
        result = { id: message.id, offset: message.offset, data: bytes.toString('base64') }
      } else if (message.op === 'upload:start') {
        const book = message.book
        if (!book || !Number.isSafeInteger(book.size) || book.size < 1 || book.size > MAX_BYTES || await library.getBook(book.id)) throw new Error('书籍无法接收')
        if (upload?.busy) throw Error('上传忙')
        const resumable = /^[a-f0-9]{64}$/.test(book.contentHash)
        const id = resumable ? require('node:crypto').createHmac('sha256', key).update(book.contentHash).digest('hex') : randomUUID()
        const file = path.join(root, id + '.part')
        const handle = await fs.open(file, 'a')
        let received
        try {
          received = (await handle.stat()).size
          if (received > book.size) throw Error('上传文件无效')
        } finally { await handle.close() }
        uploads.set(key, { id, book, file, received })
        result = { uploadId: id, received }
      } else if (message.op === 'upload:chunk') {
        if (!upload || upload.busy || message.uploadId !== upload.id || message.offset !== upload.received || typeof message.data !== 'string') throw new Error('上传顺序无效')
        const chunk = Buffer.from(message.data, 'base64')
        if (!chunk.length || chunk.length > 1024 * 1024 || upload.received + chunk.length > upload.book.size) throw new Error('上传分块无效')
        upload.busy = true
        try {
          const handle = await fs.open(upload.file, 'a')
          try { await handle.writeFile(chunk); await handle.sync() } finally { await handle.close() }
          upload.received += chunk.length
        } finally { upload.busy = false }
        result = { received: upload.received }
      } else if (message.op === 'upload:finish') {
        if (!upload || upload.busy || message.uploadId !== upload.id || upload.received !== upload.book.size) throw new Error('上传文件不完整')
        const current = upload
        current.busy = true
        try { result = { book: await library.importSyncedBook(current.book, null, current.file) } }
        finally { uploads.delete(key) }
        hooks.changed?.()
      } else throw new Error('未知的同步操作')
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify(await sealSync(key, result)))
    } catch {
      response.writeHead(400)
      response.end()
    }
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '0.0.0.0', resolve) })
  return { secret, pin, expires, port: server.address().port, close: () => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
    server.closeAllConnections()
  }) }
}

module.exports = { createSyncServer }
