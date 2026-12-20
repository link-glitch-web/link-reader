import { encode64, decode64 } from './sync-crypto.mjs'

const algorithm = { name: 'ECDH', namedCurve: 'P-256' }
export async function ephemeral() {
  const keys = await crypto.subtle.generateKey(algorithm, false, ['deriveBits'])
  const publicKey = encode64(new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)))
  return {
    publicKey,
    async derive(peer, invitation) {
      const publicKey = await crypto.subtle.importKey('raw', decode64(peer), algorithm, false, [])
      const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, keys.privateKey, 256)
      const key = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveBits'])
      return encode64(new Uint8Array(await crypto.subtle.deriveBits({
        name: 'HKDF', hash: 'SHA-256', salt: decode64(invitation), info: new TextEncoder().encode('link-reader-v2.1')
      }, key, 256)))
    }
  }
}
