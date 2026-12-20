const fs = require('node:fs/promises')
const { createReadStream } = require('node:fs')
const { createHash, randomUUID } = require('node:crypto')
const path = require('node:path')

async function hashes(file, txt) {
  const raw = createHash('sha256'), normalized = createHash('sha256')
  let cr = false
  for await (const chunk of createReadStream(file, { highWaterMark: 1048576 })) {
    raw.update(chunk)
    if (txt) {
      let str = chunk.toString('latin1')
      if (cr && str.startsWith('\n')) str = str.slice(1)
      cr = str.endsWith('\r')
      normalized.update(str.replace(/\r\n?/g, '\n'), 'latin1')
    }
  }
  return { contentHash: raw.digest('hex'), ...(txt && { normalizedHash: normalized.digest('hex') }) }
}

async function atomic(file, bytes, backup = true) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    const handle = await fs.open(tmp, 'wx', 0o600)
    try { await handle.writeFile(bytes); await handle.sync() } finally { await handle.close() }
    if ((await hashes(tmp)).contentHash !== createHash('sha256').update(bytes).digest('hex')) throw Error('落盘校验失败')
    if (backup) {
      const previous = await fs.readFile(file).catch(e => { if (e.code !== 'ENOENT') throw e })
      if (previous) await atomic(file + '.bak', previous, false)
    }
    await fs.rename(tmp, file)
  } finally { await fs.rm(tmp, { force: true }) }
}
module.exports = { atomic, hashes }
