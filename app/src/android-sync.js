import { transfer } from '../../shared/annotation-transfer.mjs'
import { ephemeral } from '../../shared/pair.mjs'
import { sealSync, openSync } from '../../shared/sync-crypto.mjs'

export function syncAddress(address) {
  if (typeof address !== 'string') throw new Error('请输入电脑的局域网地址')
  const parts = address.trim().split('.').map(Number)
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) throw new Error('电脑地址无效')
  const [first, second] = parts
  if (!(first === 10 || first === 172 && second >= 16 && second <= 31 || first === 192 && second === 168)) throw new Error('只能连接局域网内的电脑')
  return parts.join('.')
}

export function createAndroidSyncClient({ address, secret, requestAccess = async () => {}, fetchImpl = fetch, nativePost = null, port = 17858 }) {
  const host = syncAddress(address)
  if (typeof secret !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new Error('配对密钥无效')
  async function send(message) {
    await requestAccess()
    const url = `http://${host}:${port}/v1/sync`
    const packet = await sealSync(secret, message)
    if (nativePost) {
      const response = await nativePost({ url, headers: { 'Content-Type': 'application/json' }, data: packet, responseType: 'json', connectTimeout: 20000, readTimeout: 20000 })
      if (response.status < 200 || response.status >= 300) throw new Error([400,401].includes(response.status) ? '配对密钥不匹配或请求无效' : `电脑连接失败（${response.status}）`)
      return openSync(secret, typeof response.data === 'string' ? JSON.parse(response.data) : response.data)
    }
    const response = await fetchImpl(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(packet), signal: AbortSignal.timeout(20000)
    })
    if (!response.ok) throw new Error([400,401].includes(response.status) ? '配对密钥不匹配或请求无效' : `电脑连接失败（${response.status}）`)
    return openSync(secret, await response.json())
  }
  let chunked=false,delta=false
  let removals = []
  let supportsProgress = false
  async function list() {
    const status = await send({ op: 'status' })
    if (status.version !== 1) throw new Error('电脑阅读器版本不兼容')
    const listing = await send({ op: 'list' })
    chunked=listing.annotationSync===1
    delta=chunked && listing.annotationDelta===1
    removals = listing.removals || []
    supportsProgress = listing.progressSync === 1
    return listing.books
  }
  async function compareProgress(id, expected, next, phone) {
    if (!supportsProgress) throw new Error('请更新电脑端以同步进度')
    return send({ op: 'progress', id, expected, next, lastOpenedAt: phone.lastOpenedAt,
      textLength: phone.textLength, pageCount: phone.pageCount })
  }
  async function download(book, receive) {
    if (!book || !Number.isSafeInteger(book.size) || book.size < 1 || book.size > 50 * 1024 * 1024) throw new Error('书籍大小无效')
    async function read(offset) {
      const result = await send({ op: 'read', id: book.id, offset, length: Math.min(1024 * 1024, book.size - offset) })
      if (result.id !== book.id || result.offset !== offset || typeof result.data !== 'string') throw new Error('书籍分块无效')
      if (Uint8Array.fromBase64) {
        const chunk = Uint8Array.fromBase64(result.data)
        if (chunk.length !== Math.min(1048576, book.size - offset)) throw Error('书籍内容不完整')
        return chunk
      }
      const binary = atob(result.data)
      if (binary.length !== Math.min(1024 * 1024, book.size - offset)) throw new Error('书籍内容不完整')
      const chunk = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) chunk[i] = binary.charCodeAt(i)
      return chunk
    }
    if (receive) return receive(read)
    const bytes = new Uint8Array(book.size)
    for (let offset = 0; offset < book.size; offset += 1048576) bytes.set(await read(offset), offset)
    return bytes
  }
  async function upload(book, bytes) {
    if (book.size > 50 * 1024 * 1024 || (typeof bytes !== 'function' && (!(bytes instanceof Uint8Array) || bytes.length !== book.size))) throw new Error('上传文件大小无效')
    const { uploadId, received = 0 } = await send({ op: 'upload:start', book })
    if (!Number.isSafeInteger(received) || received < 0 || received > book.size || typeof uploadId !== 'string') throw new Error('电脑未接受上传')
    for (let offset = received; offset < book.size; offset += 1024 * 1024) {
      const chunk = typeof bytes === 'function' ? await bytes(offset) : bytes.subarray(offset, offset + 1024 * 1024)
      let binary = ''
      if (!chunk.toBase64) for (let i = 0; i < chunk.length; i += 8192) binary += String.fromCharCode(...chunk.subarray(i, i + 8192))
      const answer = await send({ op: 'upload:chunk', uploadId, offset, data: chunk.toBase64 ? chunk.toBase64() : btoa(binary) })
      if (answer.received !== offset + chunk.length) throw new Error('电脑接收位置不一致')
    }
    const finished = await send({ op: 'upload:finish', uploadId })
    if (finished.book?.id !== book.id) throw new Error('电脑保存书籍失败')
    return finished.book
  }
  async function pair(pin) {
    const local = await ephemeral()
    const result = await send({ op: 'pair', pin, publicKey: local.publicKey })
    secret = await local.derive(result.publicKey, secret)
    return secret
  }
  return { pair, list, removals: () => removals,
    remove: ({ id, contentHash, revision }) => send({ op: 'remove', id, expected: { contentHash, revision } }), download, upload, compareProgress, get delta(){return delta}, get chunked(){return chunked}, extras: payload => chunked ? transfer(send,payload) : send({ op: 'extras', payload }) }
}
