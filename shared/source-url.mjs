export function webURL(value, base) {
  const u = new URL(value, base)
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !u.hostname.includes('.') ||
    /\.local$|\.localhost$|^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./i.test(u.hostname)) throw Error('只允许公开的 HTTPS 来源')
  return u.href
}

export function privateURL(value, base) {
  const u = new URL(value,base)
  if (!['http:','https:'].includes(u.protocol) || u.username || u.password ||
      !/^(?:localhost|(?:127|10)\.\d+\.\d+\.\d+|(?:192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+)$/.test(u.hostname) ||
      base && u.origin!==new URL(base).origin) throw Error('仅允许同一局域网书库地址')
  return u.href
}
