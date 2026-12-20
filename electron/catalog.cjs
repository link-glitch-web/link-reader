const https = require('node:https')
const dns = require('node:dns')
const active = new Map()
function cancel(id) { active.get(id)?.destroy(Error('已取消')) }

async function catalog(url, small, lan=false, id, report, init={}) {
  const { webURL, privateURL } = await import('../shared/source-url.mjs')
  const validate = (value, base) => lan===true?privateURL(value,base):webURL(value,base)
  const validateHost = value => lan===true?privateURL(value):webURL(value)
  let current = new URL(validate(url))
  const limit = small ? 2097152 : 52428800
  const method = String(init.method || 'GET').toUpperCase()
  if(!['GET','POST'].includes(method)) throw Error('请求方式无效')
  const body = method==='POST' ? String(init.body || '') : undefined
  const headers = { 'User-Agent':'LinkReaderOSS/5.0', 'Accept-Encoding':'identity', ...(init.headers || {}) }

  let target = current
  let requestMethod = method
  let requestBody = body
  const requestHeaders = { ...headers }
  for (let hops=0; hops<=3; hops++) {
    if (requestMethod==='POST') requestHeaders['Content-Length'] = Buffer.byteLength(requestBody || '')
    else delete requestHeaders['Content-Length']
    const result = await getOnce(target, small, lan, id, report, limit,
      { method:requestMethod, body:requestBody, headers:requestHeaders, validateHost })
    if (!result.redirect) return result.buffer
    try { target = new URL(validate(result.redirect, target.href)) }
    catch { throw Error('来源跳转地址无效') }
    if (result.status===303 || ((result.status===301||result.status===302) && requestMethod==='POST')) {
      requestMethod = 'GET'
      requestBody = undefined
    }
  }
  throw Error('来源跳转次数过多')
}

function getOnce(target, small, lan, id, report, limit, { method, body, headers, validateHost }) {
  return new Promise((resolve,reject) => {
    const options = {
      agent:false, family:4, method, headers,
      lookup(host, opts, callback) {
        dns.lookup(host, {family:4}, (error, ip) => {
          if (error) return callback(error)
          try { validateHost('https://' + ip); callback(null,ip,4) }
          catch (e) { callback(e) }
        })
      }
    }
    const req = (target.protocol==='http:'?require('node:http'):https).request(target, options, res => {
      if(small){clearTimeout(timer);timer=setTimeout(()=>req.destroy(Error('读取超时')),15000)}
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.destroy(); resolve({redirect:res.headers.location,status:res.statusCode}); return
      }
      if (res.statusCode !== 200) { res.destroy(); reject(Error('来源返回 ' + res.statusCode)); return }
      const parts = []
      let length = 0
      res.on('data', chunk => {
        length += chunk.length
        if (length > limit) res.destroy(Error('文件过大'))
        else {
          parts.push(chunk)
          if(!small) report?.({id,done:length,total:Number(res.headers['content-length'])||0})
        }
      })
      res.on('error',reject)
      res.on('end', () => resolve({buffer:Buffer.concat(parts)}))
    })
    let timer = setTimeout(() => req.destroy(Error('来源超时')), small ? 15000 : 90000)
    active.set(id,req)
    req.on('close', () => {active.delete(id);clearTimeout(timer)})
    req.on('error',reject)
    if (method==='POST') req.write(body || '')
    req.end()
  })
}
module.exports = { catalog,cancel }
