const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export function encode64(bytes) {
  if (bytes.toBase64) return bytes.toBase64({ alphabet: 'base64url', omitPadding: true })
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decode64(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('配对密钥或加密数据无效')
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value, { alphabet: 'base64url' })
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4))
  return Uint8Array.from(binary, character => character.charCodeAt(0))
}

export function newSyncSecret() { return encode64(crypto.getRandomValues(new Uint8Array(32))) }

async function keyFrom(secret) {
  const bytes = decode64(secret)
  if (bytes.length !== 32) throw new Error('配对密钥长度无效')
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function sealSync(secret, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(secret), encoder.encode(JSON.stringify(value)))
  return { iv: encode64(iv), data: encode64(new Uint8Array(ciphertext)) }
}

export async function openSync(secret, packet) {
  if (!packet || typeof packet !== 'object') throw new Error('加密数据无效')
  const iv = decode64(packet.iv)
  if (iv.length !== 12) throw new Error('加密数据无效')
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFrom(secret), decode64(packet.data))
  return JSON.parse(decoder.decode(plaintext))
}
