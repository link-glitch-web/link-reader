// Bounded edit distance, anchored by independent thirds of the quotation.
function distance(a,b,limit){
  let prev=Array.from({length:b.length+1},(_,i)=>i)
  for(let i=1;i<=a.length;i++){
    const row=[i]
    for(let j=1;j<=b.length;j++)row.push(Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+Number(a[i-1]!==b[j-1])))
    if(Math.min(...row)>limit)return Infinity
    prev=row
  }
  return prev[b.length]
}
export function locateQuote(text,{exact,prefix='',suffix=''}){
  if(!exact)return null
  const boundary=(i,j)=>Number(!!prefix&&text.slice(0,i).endsWith(prefix))+Number(!!suffix&&text.startsWith(suffix,j))
  let best=null,tied=false
  function consider(i,j,d){
    if(i<0||j>text.length)return
    const score=boundary(i,j)*2-d
    if(!best||score>best.score){best={start:i,end:j,score};tied=false}
    else if(score===best.score && i!==best.start)tied=true
  }
  for(let i=text.indexOf(exact);i>=0;i=text.indexOf(exact,i+1))consider(i,i+exact.length,0)
  if(best)return tied?null:best
  if(exact.length<6||exact.length>256)return null
  const k=exact.length<16?1:2
  const seen=new Set(),step=Math.floor(exact.length/(k+1))
  for(let n=0;n<=k;n++){
    const part=exact.slice(n*step,(n+1)*step)
    for(let hit=text.indexOf(part);hit>=0;hit=text.indexOf(part,hit+1)){
      for(let shift=-k;shift<=k;shift++){
        const i=hit-n*step+shift
        if(i<0||seen.has(i))continue
        if(seen.size>=80)return null
        seen.add(i)
        for(let delta=-k;delta<=k;delta++){
          const j=i+exact.length+delta
          const d=distance(exact,text.slice(i,j),k)
          if(d<=k)consider(i,j,d)
        }
      }
    }
  }
  return tied?null:best
}

export function context(range){
  const doc=range.startContainer.ownerDocument
  const before=doc.createRange(),after=doc.createRange()
  before.selectNodeContents(doc.body)
  before.setEnd(range.startContainer,range.startOffset)
  after.selectNodeContents(doc.body)
  after.setStart(range.endContainer,range.endOffset)
  return {prefix:before.toString().slice(-32),suffix:after.toString().slice(0,32)}
}

export async function repair(view,locator,quote){
  let resolved
  try{resolved=await view.resolveCFI(locator.cfi)}catch{}
  const center=locator.section??resolved?.index
  if(!Number.isInteger(center))return
  for(const index of [center,center-1,center+1]){
    const section=view.book.sections[index]
    if(!section?.createDocument)continue
    const doc=await section.createDocument()
    if(index===resolved?.index){
      try{if(resolved.anchor(doc).toString()===quote.exact)return locator}catch{}
    }
    const match=locateQuote(doc.body.textContent,quote)
    if(!match)continue
    const walker=doc.createTreeWalker(doc.body,4)
    const range=doc.createRange()
    let at=0
    for(let node;node=walker.nextNode();){
      const end=at+node.length
      if(match.start>=at&&match.start<end)range.setStart(node,match.start-at)
      if(match.end<=end){
        range.setEnd(node,match.end-at)
        return {...locator,section:index,cfi:view.getCFI(index,range)}
      }
      at=end
    }
  }
}
