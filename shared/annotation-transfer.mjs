import { encode64, decode64 } from './sync-crypto.mjs'
const size=256*1024
const bytes=value=>new TextEncoder().encode(JSON.stringify(value))
const hash=async data=>encode64(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))
const parse=data=>JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(data))
async function part(data,cursor) {
  const chunk=data.subarray(cursor,cursor+size)
  return {cursor,data:encode64(chunk),checksum:await hash(chunk)}
}
async function append(target,cursor,packet) {
  const data=decode64(packet.data)
  if(cursor!==packet.cursor || data.length!==Math.min(size,target.length-cursor) || await hash(data)!==packet.checksum)
    throw Error('批注分片校验失败')
  target.set(data,cursor)
  return cursor+data.length
}
export function receiver(exchange) {
  const sessions=new Map()
  return async (key,m)=>{
    const s=sessions.get(key)
    if(m.action==='begin'){
      if(!Number.isSafeInteger(m.length)||m.length<1||m.length>64*1024*1024) throw Error('批注大小异常')
      if(s?.id===m.id) return {cursor:s.cursor,total:s.output?.length}
      sessions.set(key,{id:m.id,input:new Uint8Array(m.length),cursor:0})
      return {cursor:0}
    }
    if(!s || s.id!==m.id) throw Error('批注会话已失效')
    if(m.action==='read' && s.output) return part(s.output,m.cursor)
    if(m.action==='finish'){
      if(s.cursor!==s.input.length || await hash(s.input)!==s.id) throw Error('批注不完整')
      if(!s.output) s.output=bytes(await deltaExchange(exchange,parse(s.input)))
      return {total:s.output.length}
    }
    s.cursor=await append(s.input,s.cursor,m)
    return {cursor:s.cursor}
  }
}
export async function transfer(send,payload) {
  const input=bytes({...payload,requestId:crypto.randomUUID()}),id=await hash(input)
  async function call(action,data){
    const message={op:'annotation',action,id,...data}
    try{return await send(message)}catch{return send(message)}
  }
  let {cursor}=await call('begin',{length:input.length})
  while(cursor<input.length) {
    const packet=await part(input,cursor)
    try {cursor=(await call('write',packet)).cursor}
    catch(e){
      const state=await call('begin',{length:input.length})
      if(state.cursor<=cursor) throw e
      cursor=state.cursor
    }
  }
  const {total}=await call('finish')
  if(!Number.isSafeInteger(total)||total<1||total>64*1024*1024) throw Error('响应大小异常')
  const output=new Uint8Array(total)
  for(let at=0;at<total;) at=await append(output,at,await call('read',{cursor:at}))
  return parse(output)
}

// Replace unchanged rows with references to the recipient's exact SHA-256 baseline.
export async function fingerprints(items){
  const out=[]
  for(let i=0;i<items.length;i+=32)
    out.push(...await Promise.all(items.slice(i,i+32).map(item=>hash(bytes(item)))))
  return out
}
function expand(rows,base){
  return rows.map(row=>{
    if(typeof row!=='number')return row
    if(!Number.isSafeInteger(row)||!base[row])throw Error('同步基线已变更')
    return base[row]
  })
}
async function compact(rows,known){
  const indexes=new Map(known.map((key,i)=>[key,i]))
  return (await fingerprints(rows)).map((key,i)=>indexes.get(key)??rows[i])
}
export async function deltaExchange(exchange,payload){
  if(!payload.known&&!payload.expectedHash)return exchange(payload)
  const {ids,known,next,expectedHash}=payload
  const current=await exchange({ids})
  if(known){
    if(!current.annotations?.[0])return current
    return {...current,annotations:[await compact(current.annotations[0],known)]}
  }
  if(await hash(bytes(current))!==expectedHash)return {stale:true}
  const restored={...next,annotations:[expand(next.annotations[0],current.annotations[0])]}
  return exchange({ids,expected:current,next:restored})
}
export async function fetchDelta(client,ids,base){
  const pc=await client.extras({ids,known:await fingerprints(base)})
  if(pc.annotations?.[0])pc.annotations=[expand(pc.annotations[0],base)]
  return pc
}
export async function sendDelta(client,ids,pc,next){
  const rows=await compact(next.annotations[0],await fingerprints(pc.annotations[0]))
  return client.extras({ids,expectedHash:await hash(bytes(pc)),next:{...next,annotations:[rows]}})
}
