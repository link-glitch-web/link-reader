export function searchTerms(input){
  const title=input.trim().replace(/^《(.+)》$/u,'$1').trim()
  const alias=title.match(/^(.+?)\s*[（(]([^()（）]+)[）)]$/u)
  const compact=title.replace(/\s+/g,'').replace(/[\[【][^\]】]+\]$/u,'')
  return [...new Set(alias?[alias[1],alias[2],title]:[title,compact])].filter(Boolean)
}

export function matchesBook(book,terms,normalize){
  const key=s=>normalize(s).toLowerCase().replace(/[\s·，、《》〈〉「」『』！!?？：:；;。,。、/\\|_—–\-~～"“”'‘’【】［］\[\]（）()]/gu,'')
  const values=[book.title,book.author||''].map(key)
  return terms.some(q=>key(q)&&values.some(v=>v.includes(key(q))))
}

export function deadline(parent,ms=5000){
  const ac=new AbortController()
  const abort=()=>ac.abort()
  if(parent?.aborted)abort()
  else{
    parent?.addEventListener('abort',abort,{once:true})
    const timer=setTimeout(abort,ms)
    ac.signal.addEventListener('abort',()=>{
      clearTimeout(timer)
      parent?.removeEventListener('abort',abort)
    },{once:true})
  }
  return ac.signal
}
