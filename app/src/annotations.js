export function mergeAnnotations(local,remote,base=[]) {
  const map=list=>new Map(list.map(n=>[n.id,n]))
  const a=map(local), b=map(remote), previous=map(base)
  const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y)
  const order=(x,y)=>(x.rev||0)-(y.rev||0) || Number(!!x.deleted)-Number(!!y.deleted) ||
    x.updatedAt-y.updatedAt || JSON.stringify(x).localeCompare(JSON.stringify(y),'en')
  const copies=[]
  const main=[...new Set([...a.keys(),...b.keys()])].sort().map(id=>{
    const x=a.get(id),y=b.get(id),old=previous.get(id)
    if(!x || !y) return x||y
    const [winner,loser]=order(x,y)>0?[x,y]:[y,x]
    if(x.type!=='bookmark' && (x.deleted || y.deleted)) return winner.deleted?winner:loser
    if(same(x,old)) return y
    if(same(y,old)) return x
    const concurrent=old || (x.baseRev??x.rev-1)===(y.baseRev??y.rev-1)
    if(concurrent && x.type!=='bookmark' && (x.note!==y.note || x.content!==y.content || x.quote.exact!==y.quote.exact)) {
      const origin=JSON.stringify([id,loser.rev,loser.updatedAt,loser.note,loser.content,loser.quote.exact])
      if(!local.concat(remote).some(n=>n.conflictOrigin===origin))
        copies.push({...loser,id:crypto.randomUUID(),conflictOrigin:origin,baseRev:0,rev:1,note:'[同步冲突副本] '+loser.note})
    }
    return winner
  })
  return main.concat(copies)
}

export function validItems(list,hash) {
  if(!Array.isArray(list) || list.some(n=>!n || typeof n.id!=='string' || !n.locator ||
    (n.type==='bookmark' ? !Number.isSafeInteger(n.at) || typeof n.label!=='string' :
    n.tags!=null && (!Array.isArray(n.tags)||n.tags.some(t=>typeof t!=='string')) ||
    typeof n.quote?.exact!=='string' || typeof n.note!=='string' ||
    !(Number.isSafeInteger(n.locator.txtOffset) || Number.isSafeInteger(n.locator.pdfPage) || typeof n.locator.cfi==='string'))))
    throw Error('批注数据无效')
  return list.map(n=>({...n,contentHash:hash,rev:Number.isSafeInteger(n.rev)?n.rev:1}))
}

export function bookmarkItems(marks,old,hash,type) {
  const now=Date.now()
  const previous=new Map(old.map(m=>[m.at,m]))
  const result=marks.map(({at,label,cfi})=>{
    const item=previous.get(at)
    if(item && !item.deleted && item.label===label && item.locator.cfi===cfi) return item
    return {id:item?.id || crypto.randomUUID(),contentHash:hash,type:'bookmark',at,label,rev:(item?.rev||0)+1,
      locator:cfi?{cfi}:type==='pdf'?{pdfPage:at}:{txtOffset:at},deleted:false,createdAt:item?.createdAt||now,updatedAt:now}
  })
  const ids=new Set(result.map(m=>m.id))
  return result.concat(old.filter(m=>!ids.has(m.id)).map(m=>m.deleted?m:{...m,deleted:true,deletedAt:now,updatedAt:now,rev:(m.rev||0)+1}))
}
