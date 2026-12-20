import { syncAddress } from './android-sync.js'

export function pairingCode(address, secret) {
  const host = syncAddress(address)
  if (typeof secret !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new Error('配对密钥无效')
  return `linkreader://pair?host=${host}&secret=${secret}`
}

export function parsePairingCode(value) {
  let url
  try { url = new URL(value) } catch { throw new Error('二维码内容无效') }
  if (url.protocol !== 'linkreader:' || url.host !== 'pair') throw new Error('不是 Link 阅读配对码')
  const host = syncAddress(url.searchParams.get('host'))
  const secret = url.searchParams.get('secret')
  pairingCode(host, secret)
  return { address: host, secret }
}
