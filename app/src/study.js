import {emptyMessage} from './dress.js'
import offline from './glossary.json' with {type:'json'}
import { context,repair } from './reanchor.js'
import { editText } from './shell.js'
import { records } from './private-records.js'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'

const $ = id => document.getElementById(id)
export const parseTags=value=>[...new Set(value.split(/[，,、#\s]+/u).filter(Boolean).map(t=>t.slice(0,30)))].slice(0,20)
const colors = ['yellow','green','coral','purple']
const native = Capacitor.getPlatform() === 'android'
const voice = native && registerPlugin('Narrator')
const get = book => JSON.parse(records.getItem('notes:' + book.id) || '[]')
const put = (book, list) => records.setItem('notes:' + book.id, JSON.stringify(list))
export function plainNotes(items,title){
  const name=(title||'未命名').replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').trim().slice(0,100)
  const text=items.map(n=>[n.chapter,'　'+n.quote.exact.replaceAll('\n','\n　'),n.note&&'想法　'+n.note,n.tags?.join('、')].filter(Boolean).join('\n\n')).join('\n\n────────────\n\n')
  return {name:name+'笔记.txt',text:'《'+name+'》\n\n'+text}
}
export function noteInPeriod(note,period,month,now=new Date()){
  if(period==='all')return true
  const date=new Date(note.createdAt)
  if(period==='choose')return month===date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')
  const start=new Date(now.getFullYear(),now.getMonth(),period==='month'?1:now.getDate()-(period==='week'?6:0))
  return date>=start && date<=now
}

export function notebookText(items){
  return items.map(n=>['《'+n.title+'》',n.author||n.book?.author,n.chapter,
    n.quote.exact,n.note&&'想法　'+n.note,n.tags?.join('、'),
    new Date(n.createdAt).toLocaleString('zh-CN')].filter(Boolean).join('\n')).join('\n\n')
}

export async function save(blob, name) {
  if (native) {
    const path = 'link-export.tmp'
    try {
      for (let i=0;i<blob.size;i+=524288) {
        const bytes = new Uint8Array(await blob.slice(i,i+524288).arrayBuffer())
        const data = bytes.toBase64 ? bytes.toBase64() : Array.from({ length: Math.ceil(bytes.length/8190) },(_,j) => btoa(String.fromCharCode(...bytes.subarray(j*8190,j*8190+8190)))).join('')
        await Filesystem[i ? 'appendFile' : 'writeFile']({ directory:Directory.Cache, path, data })
      }
      await registerPlugin('LocalBackup').save({ name })
    } finally { await Filesystem.deleteFile({ directory:Directory.Cache, path }).catch(() => {}) }
    return
  }
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

const palette = {yellow:'#eab308', green:'#10b981', coral:'#fb7185', purple:'#a78bfa'}
function markText(el, start, end, note, bubble) {
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
  let pos=0
  const parts=[]
  for(let node; (node=walker.nextNode());) {
    const length=node.length
    if(pos<end && pos+length>start) parts.push([node,Math.max(0,start-pos),Math.min(length,end-pos)])
    pos+=length
  }
  for(const [node,a,b] of parts) {
    const range=new Range()
    range.setStart(node,a)
    range.setEnd(node,b)
    const mark=document.createElement('mark')
    mark.dataset.id=note.id
    mark.dataset.line=note.style
    mark.style.setProperty('--tint',palette[note.color] || palette.yellow)
    if(bubble && note.note && node===parts.at(-1)[0]) mark.className='bubble'
    range.surroundContents(mark)
  }
}
export function paint(book, paragraphs) {
  if(!book) return
  const notes=get(book).filter(n=>!n.deleted && n.contentHash===book.contentHash)
  for(const el of document.querySelectorAll('#txtParagraphs p,.textLayer')) {
    const page=Number(el.dataset.page)
    if((book.type==='pdf')!==!!page) continue
    for(const mark of el.querySelectorAll('mark[data-id]')) mark.replaceWith(...mark.childNodes)
    el.normalize()
    const base=page?0:Number(el.dataset.start)
    const thoughts=[]
    for(const n of notes) {
      const loc=n.locator
      if(page && page!==loc.pdfPage) continue
      const start=(page?loc.start:loc.txtOffset)-base
      const end=(loc.end ?? loc.txtOffset+n.quote.exact.length)-base
      const from=el.offsets?.forward[start]??start,to=el.offsets?.forward[end]??end
      if(from<el.textContent.length && to>0){
        markText(el,from,to,n,false)
        if(n.note) thoughts.push(n.id)
      }
    }
    if(thoughts.length){
      const mark=[...el.querySelectorAll('mark')].findLast(m=>thoughts.includes(m.dataset.id))
      if(mark){mark.className='bubble';mark.dataset.count=thoughts.length}
    }
  }
}
export async function publicationNotes(view,book) {
  const { Overlayer }=await import('foliate-js/overlayer.js')
  view.addEventListener('draw-annotation',({detail:{draw,annotation:n}})=>{
    draw(n.style==='wavy'?Overlayer.squiggly:n.style==='underline'?Overlayer.underline:Overlayer.highlight,{color:palette[n.color]})
  })
  const checked=new Set()
  view.addEventListener('create-overlay',async({detail:{index}})=>{
    for(const n of get(book)){
      if(n.deleted||!n.locator.cfi)continue
      let section=n.locator.section
      if(section==null)try{section=(await view.resolveCFI(n.locator.cfi))?.index}catch{}
      if(section!==index)continue
      if(!checked.has(n.id)){
        checked.add(n.id)
        const locator=await repair(view,n.locator,n.quote).catch(()=>null)
        if(!view.isConnected)return
        if(locator && locator.cfi!==n.locator.cfi){
          n.locator=locator
          put(book,get(book).map(m=>m.id===n.id && !m.deleted && m.rev===n.rev?{...m,locator,baseRev:m.rev,rev:(m.rev||1)+1,updatedAt:Date.now()}:m))
        }
      }
      await view.addAnnotation({...n,value:n.locator.cfi}).catch(()=>{})
    }
  })
  view.addEventListener('show-annotation',({detail:{range,value}})=>{
    const note=get(book).find(n=>!n.deleted && n.locator.cfi===value)
    if(note) showPick(note,range,true)
  })
  view.addEventListener('load',({detail:{doc,index}})=>{
    doc.addEventListener('selectionchange',()=>selection(doc,range=>({cfi:view.getCFI(index,range),section:index})))
  })
}
let showPick, selection
const art = [new URL('./mountains.png',import.meta.url).href,new URL('./moon.png',import.meta.url).href,new URL('./rose.png',import.meta.url).href,new URL('./sea.png',import.meta.url).href,new URL('./poster.png',import.meta.url).href,new URL('./press.png',import.meta.url).href]
let current, generation = 0
async function card() {
  const version = ++generation
  const i = $('template').selectedIndex
  const image = new Image()
  if (i < 6) { image.src = art[i]; await image.decode() }
  if (version !== generation) return
  const canvas = $('quoteImage')
  const ctx = canvas.getContext('2d')
  const font = i === 3 ? 'KaiTi,serif' : i === 4 ? 'sans-serif' : 'serif'
  const dark = i === 1 || i === 7
  const fg = dark ? '#f5e9c8' : '#282622'
  function wrap(text, size) {
    ctx.font = size + 'px ' + font
    const lines = []
    let line = ''
    for (const ch of text) {
      if (ch === '\n' || ctx.measureText(line+ch).width > 850) {
        lines.push(line)
        line = ''
      }
      if (ch !== '\n') line += ch
    }
    return [...lines,line]
  }
  const quote = wrap(current.quote.exact,48)
  const notes = current.note && $('withNote').checked ? wrap(current.note,34) : []
  const title = wrap('—— ' + current.title,32)
  let y = i < 6 && i !== 1 ? 620 : 280
  canvas.width = 1080
  canvas.height = Math.max(1440,y+quote.length*78+notes.length*54+title.length*48+240)
  ctx.fillStyle = ['#f6f2e9','#101928','#fff9f7','#fff','#fffdf4','#fafafa','#fff','#151719'][i]
  ctx.fillRect(0,0,1080,canvas.height)
  if (i < 6) {
    const inset = [2,3,5].includes(i) ? 54 : 0
    const h = i === 1 ? canvas.height : 500-inset
    const w = 1080-2*inset
    const scale = Math.max(w/image.width,h/image.height)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(inset,inset,w,h,i===2 ? 36 : 0)
    ctx.clip()
    if (i===5) ctx.filter = 'grayscale(1)'
    ctx.drawImage(image,540-image.width*scale/2,inset+(h-image.height*scale)/2,image.width*scale,image.height*scale)
    ctx.restore()
    if (i===1) { ctx.fillStyle='rgba(10,18,34,.68)'; ctx.fillRect(0,0,1080,h) }
    if (i===0) {
      const fade = ctx.createLinearGradient(0,350,0,500)
      fade.addColorStop(0,'#f6f2e900'); fade.addColorStop(1,'#f6f2e9')
      ctx.fillStyle=fade;ctx.fillRect(0,350,1080,151)
    }
    if (i===4) { ctx.fillStyle='#ce5531';ctx.fillRect(65,571,10,quote.length*78) }
    if (i===5) { ctx.fillStyle=fg; for(const top of [525,533]) ctx.fillRect(54,top,972,3) }
  }
  if (i < 6) {
    ctx.fillStyle = dark ? 'rgba(12,22,39,.72)' : 'rgba(255,253,245,.78)'
    ctx.beginPath()
    ctx.roundRect(80, y - 147, 920, canvas.height - y + 114, 32)
    ctx.fill()
  }
  ctx.fillStyle = i===2 ? '#a33d51' : fg
  ctx.font='100px Georgia';ctx.fillText('“',100,y-54)
  ctx.fillStyle=fg
  ctx.font='48px '+font
  ctx.textAlign = i===1 ? 'center' : 'left'
  for (const line of quote) { ctx.fillText(line,i===1 ? 540 : 110,y); y+=78 }
  y+=32
  ctx.font='34px '+font
  for (const line of notes) { ctx.fillText(line,i===1 ? 540 : 110,y); y+=54 }
  ctx.font='32px '+font;ctx.textAlign='right'
  if (i===0) ctx.fillStyle='#973c2e'
  title.forEach((line,j) => ctx.fillText(line,970,canvas.height-112-(title.length-j-1)*48))
  ctx.save()
  ctx.fillStyle='#b74733'
  ctx.fillRect(94,canvas.height-136,42,76)
  ctx.fillStyle='#fff9e6'
  ctx.font='26px serif'
  ctx.fillText('书',128,canvas.height-105)
  ctx.fillText('摘',128,canvas.height-74)
  ctx.restore()
  if(current.chapter) ctx.fillText(current.chapter,970,canvas.height-164,780)
  ctx.font='24px sans-serif';ctx.fillText('Link 阅读    '+new Date(current.createdAt).toLocaleDateString(),970,canvas.height-57)
}
function narrate(start,end){
  if(!globalThis.CSS?.highlights)return
  const light=new Highlight()
  for(const el of document.querySelectorAll('#txtParagraphs p')){
    const base=Number(el.dataset.start)
    if(base>=end)break
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
    let at=0
    const a=el.offsets?.forward[start-base]??start-base,b=el.offsets?.forward[end-base]??end-base
    for(let node;node=walker.nextNode();){
      if(at<b && at+node.length>a){
        const range=new Range()
        range.setStart(node,Math.max(0,a-at))
        range.setEnd(node,Math.min(node.length,b-at))
        light.add(range)
      }
      at+=node.length
    }
  }
  CSS.highlights.set('narration',light)
  const range=light.values().next().value
  if (range && $('txtReader').classList.contains('spread')) {
    $('txtReader').dispatchEvent(new CustomEvent('followNarration', { detail: start }))
  } else if(range){
    const viewport=$('txtReader').getBoundingClientRect(),rect=range.getBoundingClientRect()
    if(rect.bottom>viewport.bottom-30 || rect.top<viewport.top)
      $('txtReader').scrollBy({top:rect.top-viewport.top-40,behavior:'smooth'})
  }
  return !!range
}
let play = 0
export function stopVoice() {
  globalThis.CSS?.highlights?.delete('narration')
  play++
  if (native) voice.stop()
  else window.speechSynthesis?.cancel()
}
export function study(reader, books, seek, toast,locate,jump) {
  const side=$('sideNotes')
  let previous
  function renderSide(force=false){
    const {book,chapter}=reader()
    if(!book||side.hidden)return
    const key=book.id+chapter
    if(!force && key===previous)return
    previous=key
    side.replaceChildren()
    const heading=document.createElement('h3')
    heading.textContent=chapter+' · 批注'
    side.append(heading)
    for(const n of get(book).filter(n=>!n.deleted && n.chapter===chapter)){
      const button=document.createElement('button')
      button.textContent=n.quote.exact+'\n'+n.note
      button.onclick=()=>{
        const mark=[...document.querySelectorAll('mark[data-id]')].find(m=>m.dataset.id===n.id)
        if(mark)mark.scrollIntoView({behavior:'smooth',block:'center'})
        else jump(n.locator.cfi??n.locator.pdfPage??n.locator.txtOffset)
      }
      side.append(button)
    }
  }
  side.addEventListener('refresh',()=>renderSide())
  $('sideToggle').onclick=()=>{side.hidden=!side.hidden;$('more').close();renderSide(true);window.dispatchEvent(new Event('resize'))}
  const period=$('notePeriod'),month=$('noteMonth')
  const now=new Date()
  month.value=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')
  period.onchange=()=>{month.hidden=period.value!=='choose';list()}
  month.onchange=list
  for (const name of ['青绿山水','月下听海','桃花燕子','海边假日','几何书页','光影长廊','纯白','墨黑']) $('template').add(new Option(name))
  $('template').onchange = $('withNote').onchange = card
  const share = item => { current = item; $('share').showModal(); card() }
  const png = () => new Promise(resolve => $('quoteImage').toBlob(resolve))
  $('saveCard').onclick = async () => save(await png(),'书摘.png').catch(e => toast(e.message))
  $('copyCard').onclick = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({'image/png':await png()})]); toast('已复制') }
    catch { toast('当前设备请使用保存 PNG') }
  }
  function filtered() {
    const query = $('noteQuery').value.trim()
    const all=books().flatMap(book => get(book).filter(n => !n.deleted && n.contentHash === book.contentHash)
      .map(n => ({ ...n, book })))
    const picker=$('noteTag'),currentTag=picker.value
    const tags=[...new Set(all.flatMap(n=>n.tags||[]))].sort()
    picker.replaceChildren(new Option('全部标签',''),...tags.map(tag=>new Option(tag,tag)))
    if(tags.includes(currentTag))picker.value=currentTag
    return all.filter(n=>noteInPeriod(n,period.value,month.value) && (!picker.value||n.tags?.includes(picker.value)) && [n.title,n.note,n.quote.exact,...(n.tags||[])].some(s=>s?.includes(query)))
  }
  function list() {
    const entries = filtered().sort((a,b)=>(b.updatedAt||b.createdAt)-(a.updatedAt||a.createdAt))
    $('noteList').classList.toggle('skinEmpty',!entries.length)
    $('noteList').textContent = entries.length ? '' : emptyMessage($('noteList'),'notes','在正文中选择文字即可划线或写想法。')
    for (const n of entries) {
      const row = document.createElement('article')
      row.textContent = n.title + '\n' + n.quote.exact + '\n' + n.note + '\n'
      const shareBtn = document.createElement('button')
      shareBtn.textContent = '分享金句卡片'
      shareBtn.onclick = () => share(n)
      const del = document.createElement('button')
      del.textContent = '删除'
      del.onclick = () => {
        if (!confirm('删除这条笔记？')) return
        put(n.book,get(n.book).map(m => m.id === n.id ? {...m,deleted:true,deletedAt:Date.now(),baseRev:m.rev||1,rev:(m.rev||0)+1,updatedAt:Date.now()} : m))
        list()
      }
      function action(label,fn){
        const b=document.createElement('button')
        b.textContent=label;b.onclick=fn;row.append(b)
      }
      function revise(patch){
        put(n.book,get(n.book).map(m=>m.id!==n.id?m:{...m,...patch,baseRev:m.rev||1,rev:(m.rev||1)+1,updatedAt:Date.now()}))
        list()
      }
      action(n.tags?.map(t=>'#'+t).join(' ')||'添加标签',async()=>{
        const value=await editText('标签，以空格或逗号分隔',(n.tags||[]).join(' '))
        if(value!==null)revise({tags:parseTags(value)})
      })
      action('回到原文',()=>locate(n))
      action('补充想法',async()=>{const note=await editText('补充想法',n.note);if(note!==null)revise({note})})
      row.append(shareBtn, del)
      $('noteList').append(row)
    }
  }
  $('notes').addEventListener('toggle',list)
  $('noteTag').onchange=list
  $('noteQuery').oninput = list
  const text=()=>notebookText(filtered().sort((a,b)=>b.createdAt-a.createdAt))
  $('exportNotes').onclick=()=>{
    const value=text()
    if(!value)return toast('当前没有笔记')
    save(new Blob([value],{type:'text/plain;charset=utf-8'}),'Link笔记.txt').catch(e=>toast(e.message))
  }
  $('copyNotes').onclick=async()=>{
    const value=text()
    if(!value)return toast('当前没有笔记')
    try{await navigator.clipboard.writeText(value);toast('已复制笔记')}
    catch{toast('无法复制，请导出为 TXT 文件')}
  }
  $('endNotes').onclick = () => {
    const book = reader().book
    const file=plainNotes(get(book).filter(n=>!n.deleted),reader().name)
    save(new Blob([file.text],{type:'text/plain;charset=utf-8'}),file.name).catch(e=>toast(e.message))
  }
  $('souvenir').onclick = () => share({title:reader().name,quote:{exact:'本书已读完\n' + $('endStats').textContent},createdAt:Date.now()})
  let selected, sourceDoc
  showPick=(note,range,existing=false)=>{
    $('encyclopedia').hidden=true
    selected=note
    $('changed').textContent=existing?new Date(note.updatedAt||note.createdAt).toLocaleString():''
    const group=existing?get(reader().book).filter(m=>{
      if(m.deleted)return false
      if(note.locator.cfi)return m.locator.cfi===note.locator.cfi
      const start=n=>n.locator.txtOffset??n.locator.start
      const end=n=>n.locator.end??start(n)+n.quote.exact.length
      if(range.dataset?.count)return [...range.closest('p,.textLayer').querySelectorAll('mark')].some(el=>el.dataset.id===m.id)
      return m.locator.pdfPage===note.locator.pdfPage && start(m)<end(note) && start(note)<end(m)
    }):[]
    const index=group.findIndex(m=>m.id===note.id)
    $('overlap').hidden=group.length<2
    $('which').textContent=(index+1)+' / '+group.length
    $('older').onclick=()=>showPick(group.at(index-1),range,true)
    $('newer').onclick=()=>showPick(group[(index+1)%group.length],range,true)
    sourceDoc=(range.startContainer || range).ownerDocument
    $('thought').textContent=note.note || '记录此刻想法…'
    $('erase').hidden=!existing
    const panel=$('pick')
    panel.hidden=false
    // The union of two columns often includes the whole page and hides the selection.
    const fragments = [...range.getClientRects()].filter(r => r.width && r.height &&
      r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight)
    const rect = fragments.at(-1) || range.getBoundingClientRect()
    const center=(rect.left+rect.right)/2
    const half=panel.offsetWidth/2+8
    panel.style.left=Math.max(half,Math.min(innerWidth-half,center))+'px'
    panel.style.top=Math.max(8,Math.min(innerHeight-panel.offsetHeight-8,rect.top>panel.offsetHeight+10?rect.top-panel.offsetHeight-8:rect.bottom+8))+'px'
  }
  function position(node,offset) {
    const el=(node.nodeType===1?node:node.parentElement)?.closest('#txtParagraphs p,.textLayer')
    if(!el) return
    const r=new Range()
    r.selectNodeContents(el)
    r.setEnd(node,offset)
    return {at:Number(el.dataset.start||0)+(el.offsets?.back[r.toString().length]??r.toString().length),page:Number(el.dataset.page||0)}
  }
  selection=(doc,locator)=>{
    const s=doc.getSelection()
    const {book,name,text}=reader()
    if(!book || !s?.rangeCount || s.isCollapsed || !s.toString().trim()) return
    const range=s.getRangeAt(0)
    let loc
    if(locator) loc=locator(range)
    else {
      const a=position(range.startContainer,range.startOffset), b=position(range.endContainer,range.endOffset)
      if(!a || !b || a.page!==b.page) return
      loc=a.page?{pdfPage:a.page,start:a.at,end:b.at}:{txtOffset:a.at,end:b.at}
    }
    const quote={exact:s.toString(),...(locator?context(range):{})}
    if(loc.txtOffset!=null) {
      quote.prefix=text.slice(Math.max(0,loc.txtOffset-32),loc.txtOffset)
      quote.suffix=text.slice(loc.end,loc.end+32)
    }
    showPick({id:crypto.randomUUID(),contentHash:book.contentHash,title:name,chapter:reader().chapter,author:book.author,parserVersion:'link-v4',
      locator:loc,quote,note:'',color:'yellow',style:'background',createdAt:Date.now(),deleted:false},range)
  }
  document.addEventListener('selectionchange',()=>selection(document))
  $('readerView').addEventListener('click',e=>{
    const mark=e.target.closest('mark[data-id]')
    if(!mark) return
    e.stopPropagation()
    const n=get(reader().book).find(n=>n.id===mark.dataset.id)
    if(n) showPick(n,mark,true)
  },true)
  for(const id of ['txtReader','pdfReader']) $(id).addEventListener('scroll',()=>{if(getSelection().isCollapsed)$('pick').hidden=true},{passive:true})
  $('timeline').onclick=()=>{
    $('pick').hidden=true
    sourceDoc.getSelection()?.removeAllRanges()
    $('navOpen').click()
    $('keyword').value=selected.quote.exact.trim()
    $('findForm').requestSubmit()
  }
  $('pick').onpointerdown=e=>e.preventDefault()
  function change(patch) {
    const {book,paragraphs}=reader()
    const n={...selected,...patch,baseRev:selected.rev||0,rev:(selected.rev||0)+1,updatedAt:Date.now()}
    n.type=n.note?'note':'highlight'
    put(book,[...get(book).filter(m=>m.id!==n.id),n])
    sourceDoc.getSelection()?.removeAllRanges()
    $('pick').hidden=true
    renderSide(true)
    if(n.locator.cfi) document.querySelector('foliate-view').addAnnotation({...n,value:n.locator.cfi},n.deleted)
    else paint(book,paragraphs)
  }
  for(const el of $('pick').querySelectorAll('[data-color]')) el.onclick=()=>change({color:el.dataset.color})
  for(const el of $('pick').querySelectorAll('[data-line]')) el.onclick=()=>change({style:el.dataset.line})
  $('erase').onclick=()=>change({deleted:true,deletedAt:Date.now()})
  $('tagNote').onclick=async()=>{
    const value=await editText('标签，以空格或逗号分隔',(selected.tags||[]).join(' '))
    if(value!==null)change({tags:parseTags(value)})
  }
  $('think').onclick=async()=>{const note=await editText('写下你的想法',selected.note); if(note!==null) change({note})}
  $('makeCard').onclick=()=>share(selected)
  $('copyQuote').onclick=()=>navigator.clipboard.writeText(selected.quote.exact)
  const glossary=new Map(Object.entries({
    book:'书，书籍；预订。',read:'阅读，朗读。',light:'光；轻的。',journey:'旅程，旅行。',time:'时间，时刻。',world:'世界。',link:'联系，链接。',chapter:'章节。',river:'河流。',wind:'风；缠绕。',dream:'梦，梦想。',home:'家，故乡。',
    混沌:'传说中天地尚未分开的状态。',造化:'自然的创造、化育，也指福分。',菩提:'佛教用语，意为觉悟。',拂晓:'天将亮的时候。',
    斑驳:'多种颜色相杂，深浅不一。',踌躇:'犹豫不决，也形容得意。',渡口:'船只停靠、供人渡河的地方。',渡船:'往来两岸载人或货物的船。'
  }))
  let traditional,simple
  $('define').onclick=async()=>{
    const note=selected
    const word=selected.quote.exact.trim().toLowerCase()
    const local=glossary.get(word)||(Object.hasOwn(offline,word)?offline[word]:null)
    $('encyclopedia').hidden=!!local
    $('thought').textContent=local||'正在查词…'
    if(local)return
    try{
      if(!word || word.length>24)throw Error()
      const {Converter}=await import('opencc-js')
      traditional??=Converter({from:'cn',to:'tw'})
      simple??=Converter({from:'tw',to:'cn'})
      const response=await fetch('https://www.moedict.tw/a/'+encodeURIComponent(traditional(word))+'.json',{signal:AbortSignal.timeout(4000),credentials:'omit',referrerPolicy:'no-referrer'})
      const data=await response.json()
      const meaning=data.h.flatMap(item=>item.d.map(d=>d.f)).filter(Boolean).slice(0,3).join(' ').replace(/[\x60~]/g,'')
      if(!meaning)throw Error()
      if(selected===note)$('thought').textContent=simple(meaning)+' · 萌典'
    }catch{if(selected===note)$('thought').textContent='暂无释义，可点「百度搜索」。'}
  }
  $('encyclopedia').onclick=async()=>{
    const url='https://www.baidu.com/s?wd='+encodeURIComponent(selected.quote.exact.trim().slice(0,80))
    if(window.readerDesktop) return window.readerDesktop.dictionary(url)
    if(native) return registerPlugin('PrivateFiles').dictionary({url})
    window.open(url,'_blank','noopener,noreferrer')
  }
  $('listen').onclick = async () => {
    $('voice').showModal()
    const picker=$('speakers')
    const current=picker.value
    const names=native?(await voice.speakers()).names:window.speechSynthesis?.getVoices().filter(v=>v.localService).map(v=>v.name)||[]
    picker.length=1
    for(const name of names) picker.add(new Option(name,name))
    picker.value=current
  }
  $('endVoice').onclick = stopVoice
  $('startVoice').onclick = async () => {
    stopVoice()
    const token = play
    const { text, book } = reader()
    const minutes = +$('timer').value
    const deadline = minutes > 0 ? Date.now()+minutes*60000 : Infinity
    let at = book.progress.offset
    $('voice').close()
    while (play === token && at < text.length && Date.now() < deadline) {
      if(text.load && at%100000<180) await text.load(at)
      const sentence = text.slice(at,at+180).match(/^[^。！？\n]*[。！？\n]?/)[0]
      if (!sentence) break
      if (minutes < 0 && at > book.progress.offset && /^第.+[章回]/.test(sentence)) break
      if (sentence.trim()) {
        if(!narrate(at,at+sentence.length)){
          await seek(at)
          if(play!==token)return
          narrate(at,at+sentence.length)
        }
        const rate = +$('rate').value
        try {
          if (native) await voice.say({ title:book.name,text:sentence, rate, name:$('speakers').value })
          else await new Promise((resolve,reject) => {
            const utterance = new SpeechSynthesisUtterance(sentence)
            const local = speechSynthesis.getVoices().filter(v => v.localService)
            utterance.voice = local.find(v=>v.name===$('speakers').value) || local.find(v => v.lang.startsWith('zh')) || local[0]
            if (!utterance.voice) return reject()
            utterance.rate = rate
            utterance.onend = resolve
            utterance.onerror = reject
            speechSynthesis.speak(utterance)
          })
        } catch { if (play === token) toast('本机语音不可用，请检查离线语音包'); break }
      }
      at += sentence.length
    }
    if(play===token)stopVoice()
  }
}
