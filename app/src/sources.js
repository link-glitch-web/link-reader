import { webURL, privateURL } from '../../shared/source-url.mjs'
export { webURL }
// Keep the complete label for display, including any genre or edition suffix.
export function titleScore(title,query){
  const key=value=>value.replace(/[\s·，、《》！!?？：:]/g,'').toLowerCase()
  if(key(title)===key(query))return 2
  const trimmed=title.replace(/[\[【][^\]】]{1,12}[\]】]$/u,'').replace(/[（(][^()（）]{1,12}[）)]$/u,'')
  return key(trimmed)===key(query)?1:0
}
let gbk
function encodeQuery(source,query){
  let key=encodeURIComponent(query)
  if(source.charset==='gbk'){
    if(!gbk){
      gbk=new Map()
      const decoder=new TextDecoder('gb18030'),bytes=new Uint8Array(2)
      for(let i=129;i<=254;i++)for(let j=64;j<=254;j++){
        if(j===127)continue
        bytes[0]=i;bytes[1]=j
        gbk.set(decoder.decode(bytes),'%'+i.toString(16)+'%'+j.toString(16))
      }
    }
    key=Array.from(query,c=>gbk.get(c)||encodeURIComponent(c)).join('')
  }
  return key
}
export function searchURL(source,query){
  const key=encodeQuery(source,query)
  return webURL(source.searchUrl.replaceAll('{{key}}',key).replaceAll('{{page}}','1'),source.url)
}
export function searchRequest(source,query){
  const key=encodeQuery(source,query)
  const url=webURL(source.searchUrl.replaceAll('{{key}}',key).replaceAll('{{page}}','1'),source.url)
  if(source.searchMethod==='POST'){
    const body=String(source.searchBody||'s={{key}}').replaceAll('{{key}}',key).replaceAll('{{page}}','1')
    return {url,method:'POST',body,headers:{'content-type':'application/x-www-form-urlencoded'}}
  }
  return {url,method:'GET',headers:{}}
}
export function decodeSource(bytes){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
  catch{return new TextDecoder('gb18030').decode(bytes)}
}

// Same page on an alternate domain. Some sites are only blocked on mobile
// carriers' DNS/SNI path, so a mirror is a legitimate availability fallback.
export function sourceCandidates(source,value){
  let first
  try{first=new URL(webURL(value,source?.url))}catch{return [value]}
  const origins=[first.origin]
  const addOrigin=value=>{
    try{
      const origin=new URL(webURL(value)).origin
      if(!origins.includes(origin)&&origins.length<5)origins.push(origin)
    }catch{}
  }
  addOrigin(source?.url)
  for(const mirror of source?.mirrors||[])addOrigin(mirror)
  return origins.map(origin=>{
    const u=new URL(first.href)
    const base=new URL(origin)
    u.protocol=base.protocol
    u.host=base.host
    return u.href
  })
}

function mirrorable(error,signal){
  if(signal?.aborted)return false
  return !/^HTTP (?:403|429)\b/.test(String(error?.message||error))
}
export function parseSources(text) {
  const data = JSON.parse(text)
  const rows = Array.isArray(data) ? data : [data]
  if (!rows.length || rows.length > 64) throw Error('每次限 1 至 64 个书源')
  return rows.map(item => {
    if (/<\/?script|@js:|javascript:|<js>|eval\s*\(|\bfunction\s*\(|=>|\{\{(?!key\}\}|page\}\}|id\}\})/i.test(JSON.stringify(item)))
      throw Error('该规则包含动态脚本，出于安全限制已跳过')
    if (!item || typeof item !== 'object') throw Error('书源格式无效')
    const url = webURL(item.bookSourceUrl || item.url)
    const group=String(item.bookSourceGroup || item.group || '自定义').slice(0,40)
    const name = String(item.bookSourceName || item.name || new URL(url).hostname).slice(0,60)
    if (item.books) {
      if (!Array.isArray(item.books) || item.books.length > 3000) throw Error('目录格式无效')
      return { url, name, group, books:item.books.map(b => ({title:String(b.title),url:webURL(b.url,url),format:b.format})) }
    }
    if (!item.searchUrl) return { name, url, group }
    if(typeof item.searchUrl!=='string'||/,\s*\{/.test(item.searchUrl))throw Error('搜索地址格式无效')
    const method=String(item.searchMethod||'GET').toUpperCase()
    if(!['GET','POST'].includes(method))throw Error('搜索方式无效')
    if(method==='POST'&&(typeof item.searchBody!=='string'||item.searchBody.length>256))throw Error('POST 搜索需要表单正文')
    const rule = item.ruleSearch
    if (![rule?.bookList,rule?.name,rule?.bookUrl].every(s => typeof s === 'string' && s.length<256)) throw Error('需要列表、书名和文件链接规则')
    const mirrors=Array.isArray(item.mirrors)?item.mirrors.filter(m=>typeof m==='string').slice(0,4).flatMap(m=>{
      try{return [webURL(m)]}catch{return []}
    }):[]
    return { name,url,group,...(item.charset==="gbk"?{charset:"gbk"}:{}),searchUrl:item.searchUrl,
      ...(method==='POST'?{searchMethod:'POST',searchBody:item.searchBody}:{}),...(mirrors.length?{mirrors}:{}),ruleSearch:rule,
      ruleBookInfo:item.ruleBookInfo, ruleToc:item.ruleToc,ruleContent:item.ruleContent,
      ...(item.ruleFile?{ruleFile:item.ruleFile}:{}) }
  })
}

// Translate the static class/id/tag chains shared by common Legado exports.
function chain(root,selector){
  let nodes=[root]
  for(const raw of selector.split('@')){
    if(raw.startsWith('text.')){
      nodes=nodes.flatMap(n=>[...n.querySelectorAll('a')].filter(a=>a.textContent.trim()===raw.slice(5)))
      continue
    }
    const [,part,index]=raw.match(/^(.*?)(?:\.(-?\d+))?$/)
    const css=part.startsWith('class.')?'.'+part.slice(6).trim().split(/\s+/).join('.'):
      part.replace(/^id\./,'#').replace(/^tag\./,'')
    nodes=nodes.flatMap(n=>{
      const found=[...n.querySelectorAll(css)]
      return index===undefined?found:[found.at(Number(index))].filter(Boolean)
    })
  }
  return nodes
}
function select(root, selector) {
  selector=selector.replace(/^@(?:xpath|css|json):/i,'')
  if (selector.startsWith('$')) {
    let items = [root]
    for (const token of selector.slice(1).replaceAll('[*]','.*').split('.').filter(Boolean))
      items = items.flatMap(o => token === '*' ? (Array.isArray(o) ? o : []) : o && Object.hasOwn(o,token) ? [o[token]] : [])
    return items
  }
  if (selector.startsWith('/') || selector.startsWith('./')) {
    const result = (root.ownerDocument || root).evaluate(selector,root,null,globalThis.XPathResult?.ORDERED_NODE_SNAPSHOT_TYPE??7)
    if(Array.isArray(result))return result
    return Array.from({length:result.snapshotLength},(_,i) => result.snapshotItem(i))
  }
  return chain(root,selector)
}
function parse(text) {
  return /^[\s]*[\[{]/.test(text) ? JSON.parse(text) : new DOMParser().parseFromString(text,'text/html')
}
// Some sites deliver chapter paragraphs as static base64 arguments to a
// printer helper. Decode the bytes, never execute the page's scripts.
function decodeScriptBase64(text){
  const call=/document\.writeln\(\s*qsbs\.bb\(\s*(['"])([A-Za-z0-9+/=\s]+)\1\s*\)\s*\)\s*;?/g
  const decode=payload=>{
    try{
      const binary=atob(payload.replace(/\s+/g,''))
      const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0))
      return new TextDecoder('utf-8').decode(bytes)
        .replace(/<\/?script\b[^>]*>/gi,'')
        .replace(/&lt;\/?script\b[^&]*&gt;/gi,'')
        .replace(/<\/p>/gi,'</p>\n')
    }catch{return ''}
  }
  // The calls live inside <script>; replace the wrapper too, otherwise the
  // parser's script stripping would remove the decoded paragraphs again.
  return text.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gi,(all,body)=>{
    if(!/qsbs\.bb\(/.test(body))return all
    return body.replace(call,(m,quote,payload)=>decode(payload))
  })
}
function clean(raw,pattern,replacement='') {
  if(!pattern) return raw.trim()
  if(pattern.length>96 || /[(){}|]|\\[1-9]|[+*].*[+*]/.test(pattern) || replacement.includes('$')) throw Error('不支持此替换表达式')
  return raw.replace(new RegExp(pattern,'gu'),replacement).trim()
}
function read(node,spec='text') {
  const [field,pattern,replacement]=spec.split('##')
  const path=field.replace(/^@(?:css|xpath|json):/i,'')
  const split=path.startsWith('/')||path.startsWith('./')?-1:path.lastIndexOf('@')
  const selector=split<0?path:path.slice(0,split)
  const attr=split<0?'text':path.slice(split+1)
  const els=selector && !['text','href'].includes(selector)?select(node,selector):[node]
  const result=els.map(el=>typeof el!=='object'?String(el):selector==='href'||!['text','textNodes','html'].includes(attr)?el?.getAttribute(selector==='href'?'href':attr):el?.textContent).filter(Boolean).join('\n')
  return clean(result,pattern,replacement)
}
function chapterOrder(title){
  const text=String(title||'').replace(/\s+/g,' ').trim()
  let m=text.match(/第\s*(\d+)\s*[章回节话篇页]/)
  if(!m)m=text.match(/^(\d+)\s*[|｜.、．:：\-—]/)
  if(!m)m=text.match(/^(\d+)\s*(?:\S|$)/)
  return m?Number(m[1]):Number.POSITIVE_INFINITY
}
function links(text,url,list,name,link,limit) {
  return select(parse(text),list).slice(0,limit).flatMap(item=>{
    const title=read(item,name),href=read(item,link)
    return title && href?[{title,url:webURL(href,url)}]:[]
  })
}
export function extract(source,text,url) {
  const {bookList,name,bookUrl}=source.ruleSearch
  return links(text,url,bookList,name,bookUrl,60)
}
export function parsePage({source,text,url,kind},html){
  if(kind==='body'&&source.ruleContent?.decodeScriptBase64)text=decodeScriptBase64(text)
  const root=/^\s*[\[{]/.test(text)?JSON.parse(text):html(text)
  const info=source.ruleBookInfo||{},toc=source.ruleToc,body=source.ruleContent
  const field=spec=>spec?read(root,spec):''
  function next(spec){
    const href=field(spec)
    return href?webURL(href,url):null
  }
  function rows(list,name,link){
    const result=[]
    for(const node of select(root,list)){
      const title=read(node,name)
      let href=read(node,link)
      const prefix=kind==='search' && source.ruleSearch.bookPath
      if(prefix){
        if(!/^\d+$/.test(href))continue
        href=webURL(prefix+href+(prefix==='/book/'?'/':''),source.url)
      }
      if(!title||!href)continue
      try{
        const entry={title,url:webURL(href,url)}
        const exclude=kind==='search'&&source.ruleSearch.bookUrlExclude
        if(typeof exclude==='string'&&exclude.length<=96){
          try{if(new RegExp(exclude,'u').test(entry.url))continue}catch{}
        }
        if(kind==='search' && source.ruleSearch.author){
          const author=read(node,source.ruleSearch.author)
          if(author)entry.author=author
        }
        result.push(entry)
      }catch{}
    }
    return result
  }
  if(kind==='file'){
    const r=source.ruleFile
    if(!r)return {items:[]}
    return {items:rows(r.list,r.name,r.url)}
  }
  if(kind==='search'){
    const r=source.ruleSearch
    const items=rows(r.bookList,r.name,r.bookUrl)
    if(r.byline)for(const row of items){
      const raw=row.title.replace(/^\d+\.\s*/,'')
      const cut=raw.lastIndexOf('_')
      row.title=cut>0?raw.slice(0,cut):raw
      const author=cut>0?raw.slice(cut+1).split('【')[0]:''
      if(author)row.author=author
    }
    if(!r.index)return items
    const unique=new Map()
    for(const item of items){
      const path=new URL(item.url).pathname
      if(!/^\/guoxue\/[a-z0-9]+\/$/.test(path)||/^更多|部$|国学知识|四书五经|四大名著|周易起名/.test(item.title))continue
      if(!unique.has(item.url))unique.set(item.url,item)
    }
    return [...unique.values()]
  }
  if(kind==='info')return {name:field(info.name),...(info.author?{author:field(info.author)}:{}),...(info.id?{id:field(info.id)}:{}),intro:field(info.intro),next:next(info.tocUrl)}
  if(kind==='toc')return {items:rows(toc.chapterList,toc.chapterName,toc.chapterUrl),next:next(toc.nextTocUrl)}
  const [pattern,replacement]=(body.replaceRegex||'').replace(/^##/,'').split('##')
  return {value:clean(field(body.content),pattern,replacement),next:next(body.nextContentUrl)}
}

export function cleanChapter(text){
  return text.split(/\r?\n/).filter(line=>!/^\s*(?:请记住本站|请记住本书首发域名|天才一秒记住|手机用户请浏览|最快更新无错小说阅读|请勿开启浏览器阅读模式|相邻推荐[：:]|(?:PS|ＰＳ)\s*[:：]\s*求(?:月票|推荐票|收藏|订阅)|(?:PS|ＰＳ)\s*[:：]\s*书友们|推荐一款免费小说\s*app|书友们快关注起来吧|第\(\d+\/\d+\)页|喜欢本站|或推荐给朋友|传送门[：:])/iu.test(line)).join('\n').trim()
}

export async function serialBook(source,url,request,options={}){
  const toc=source.ruleToc,body=source.ruleContent
  if(!toc?.chapterList||!toc.chapterName||!toc.chapterUrl||!body?.content)throw Error('目录或正文规则不完整')
  const ask=async (target,opts)=>{
    let last
    for(const candidate of sourceCandidates(source,target)){
      try{return await request(candidate,opts)}
      catch(e){last=e;if(!mirrorable(e,options.signal))break}
    }
    throw last
  }
  let contentPage
  if(typeof body.nextContentPattern==='string'&&body.nextContentPattern.length<=96){
    try{contentPage=new RegExp(body.nextContentPattern,'u')}catch{contentPage=null}
  }
  const run=options.parse||((task)=>parsePage(task,parse))
  const page=(kind,text,url)=>run({kind,text,url,source})
  const detail=await ask(url)
  const info=await page('info',detail,url)
  async function pages(kind,start,consume,initial){
    const seen=new Set()
    let bytes=0
    for(let at=start;at;){
      // A chapter's last page often links to the next chapter. Never wander
      // past the current chapter when following content pagination links.
      if(kind==='body'&&at!==start&&entries.has(at))break
      if(seen.has(at)||seen.size>=500)throw Error('分页链接循环或过多')
      seen.add(at)
      const raw=initial??await ask(at)
      initial=null
      bytes+=raw.length
      if(bytes>52428800)throw Error('分页内容过大')
      const result=await page(kind,raw,at)
      consume(result)
      let next=result.next
      if(next&&kind==='body'){
        // Stop before walking into another chapter listed in the TOC, and
        // honour an optional per-source pattern for its own page URLs.
        if(at!==start&&entries.has(next))next=null
        if(next&&contentPage&&!contentPage.test(new URL(next).pathname))next=null
      }
      at=next
    }
  }
  const entries=new Map()
  if(toc.firstPage){
    const first=webURL(url)
    entries.set(first,{title:String(toc.firstPage),url:first})
  }
  const tocApi=toc.api
  if(tocApi?.endpoint&&tocApi.list&&tocApi.name&&tocApi.url){
    if(!info.id)throw Error('缺少目录接口需要的书籍编号')
    let total=null
    let previousTotal=null
    for(let pageNo=0;pageNo<2000;pageNo++){
      if(total!==null&&pageNo>=total)break
      const apiUrl=webURL(tocApi.endpoint.replaceAll('{{id}}',encodeURIComponent(info.id)).replaceAll('{{page}}',String(pageNo)),url)
      const raw=await ask(apiUrl)
      let data
      try{data=JSON.parse(raw)}catch{throw Error('目录接口返回无效数据')}
      if(total===null&&tocApi.total){
        const n=Number(read(data,tocApi.total))
        if(Number.isFinite(n)&&n>0)total=n
      }
      if(total!==null&&previousTotal!==null&&total!==previousTotal)throw Error('目录接口总页数发生变化')
      previousTotal=total
      const items=select(data,tocApi.list).slice(0,500).flatMap(node=>{
        const title=read(node,tocApi.name)
        const href=read(node,tocApi.url)
        if(!title||!href)return []
        try{return [{title,url:webURL(href,url)}]}catch{return []}
      })
      if(!items.length)throw Error('目录接口未返回章节')
      for(const item of items)entries.set(item.url,item)
      if(entries.size>20000)throw Error('目录超出 20000 章')
      if(total===null)break
    }
  }else await pages('toc',info.next||url,({items})=>{
    for(const item of items)entries.set(item.url,item)
    if(entries.size>20000)throw Error('目录超出 20000 章')
  },info.next?null:detail)
  const chapters=[...entries.values()]
  if(toc.sortByNumber)chapters.sort((a,b)=>chapterOrder(a.title)-chapterOrder(b.title))
  if(!chapters.length)throw Error('未找到章节')
  function validateBody(value){
    if(!value)throw Error('章节为空')
    if(/请登录后阅读|本章(?:节)?已锁定|订阅后(?:继续)?阅读|购买本章后|本章为VIP章节|试读结束|请完成安全验证|请输入验证码/i.test(value))throw Error('正文受限，无法确认章节完整')
    if(/正在手打中|手打中[，,]?请稍等|内容更新后[，,]?请重新刷新|章节错误[，,]?点此报送|内容更新后[，,]?刷新/u.test(value))throw Error('章节内容尚未更新，无法确认完整')
  }
  const cache=new Map()
  let size=0
  function chapter(i){
    if(!cache.has(i))cache.set(i,(async()=>{
      const item=chapters[i]
      const key='source:'+url+'|'+item.url
      let value=(await options.db?.read({key}))?.value
      if(value)validateBody(value)
      if(!value){
        const parts=[]
        await pages('body',item.url,({value})=>{
          value=cleanChapter(value)
          validateBody(value)
          parts.push(value)
        })
        const title=item.title.replace(/\s+/g,' ').slice(0,35)
        value=(/^第[零一二三四五六七八九十百千万两〇\d]+[章回节]/.test(title)?title:'第'+(i+1)+'章 '+title)+'\n\n'+parts.join('\n')
        await options.db?.write({key,value})
      }
      size+=new Blob([value]).size
      if(size>52428800)throw Error('超出 50 MiB 限制')
      return cleanChapter(value)
    })().catch(e=>{cache.delete(i);throw e}))
    return cache.get(i)
  }
  async function download(report,control={}){
    let cursor=0,done=0
    const parts=[],failed=[]
    async function worker(){
      while(cursor<chapters.length){
        await control.wait?.()
        const i=cursor++
        if(i>=chapters.length)return
        for(let attempt=0;attempt<=3;attempt++){
          await control.wait?.()
          try{parts[i]=await chapter(i);done++;break}
          catch(e){
            if(attempt===3)failed.push({index:i,title:chapters[i].title,error:e.message})
            else await new Promise(r=>setTimeout(r,options.retryDelay??(300*2**attempt)))
          }
        }
        report(done,chapters.length,size,failed)
      }
    }
    const settled=await Promise.allSettled(Array.from({length:4},worker))
    const stopped=settled.find(r=>r.status==='rejected')
    if(stopped)throw stopped.reason
    if(!done||failed.length && !await control.skip?.(failed))throw Error('有章节未下载，已保留进度')
    if(control.locate)control.locate(parts.slice(0,control.index).reduce((n,text)=>n+text.length+2,0))
    const result=new Blob(parts.flatMap(s=>[s,'\n\n']),{type:'text/plain'})
    if(result.size>52428800)throw Error('超出 50 MiB 限制')
    return result
  }
  return {info,chapters,chapter,preview:chapter,download}
}

export function opds(text, url, lan=false) {
  const result = []
  function append(title, links) {
    for (const link of links) {
      const type = link.type || ''
      const format = type.includes('epub') ? 'epub' : type.includes('pdf') ? 'pdf' : type.includes('text/plain') ? 'txt' : ''
      const folder = /atom\+xml|opds\+json/.test(type)
      if (!link.href || !(folder || format)) continue
      try { result.push({ title:String(title), url:(lan?privateURL:webURL)(link.href,url), folder, format }); break } catch {}
    }
  }
  if (text.trimStart().startsWith('{')) {
    const data = JSON.parse(text)
    for (const row of data.navigation || []) append(row.title,[row])
    for (const row of data.publications || []) append(row.metadata?.title,row.links || [])
  } else {
    const doc = new DOMParser().parseFromString(text,'application/xml')
    for (const e of doc.getElementsByTagNameNS('*','entry')) append(e.getElementsByTagNameNS('*','title')[0]?.textContent,
      [...e.getElementsByTagNameNS('*','link')].map(l => ({ type:l.getAttribute('type'),href:l.getAttribute('href') })))
  }
  return result
}
