import { fetchDelta,sendDelta } from '../../shared/annotation-transfer.mjs'
import { chapters, chapterIndex } from './chapters.js'
import { mergeAnnotations,validItems } from './annotations.js'
import { records, annotations, replaceAnnotations } from './private-records.js'
const skinPattern=/^(bamboo|blossom|rain|ink|amoled|navy|cat|galaxy|berry|forest)$/
const allowed = {
  skinFollow:/^(on|off)$/,skinDay:skinPattern,skinNight:skinPattern,
  'font-size': /^(1[4-9]|2\d|30)$/, spacing: /^(1[4-9]|2[0-6])$/, margin: /^(8|[1-5]\d|6[0-4])$/,
  theme: /^(paper|dark|light|pure|bamboo|parchment|dusk|amoled|xuan-grain|celadon|kraft|sakura-paper|deep-sea|pine-night)$/, turn: /^(auto|scroll|tap|swipe|cover|curl)$/, skin: /^(paper|pure|bamboo|parchment|dusk|amoled|blossom|rain|ink|navy|cat|galaxy|berry|forest)$/
}
export function options(storage) {
  const result = { 'font-size': '18', spacing: '20', margin: '20', theme: 'paper', turn: 'auto', skin: 'ink', skinFollow: storage.getItem('link-skin')?'off':'on', skinDay:'ink',skinNight:'amoled' }
  for (const [key, pattern] of Object.entries(allowed)) {
    const value = storage.getItem('link-' + key)
    if (value && pattern.test(value)) result[key] = value
  }
  return result
}
export function applyOptions(storage, data) {
  if(typeof data?.skin==='string' && allowed.skin.test(data.skin) && !allowed.skinFollow.test(data.skinFollow)){
    storage.setItem('link-skinFollow','off')
  }
  for (const [key, pattern] of Object.entries(allowed)) {
    const value = data?.[key]
    if (typeof value === 'string' && pattern.test(value)) storage.setItem('link-' + key, value)
  }
  if(storage===records && typeof window!=='undefined')window.dispatchEvent(new Event('skinrestore'))
}
export function validateMarks(values) {
  if (!Array.isArray(values) || values.length > 2000 || values.some(m =>
    !Number.isSafeInteger(m.at) || m.at < 0 || typeof m.label !== 'string' || m.label.length > 100)) throw Error('书签数据无效')
  return values.map(({ at, label, cfi }) => ({ at, label,...(typeof cfi==='string' && cfi.length<4096?{cfi}:{}) }))
}
export function marks(id) {
  return validateMarks(JSON.parse(records.getItem('marks:' + id) || '[]'))
}
export function mergeMarks(a, b, base = []) {
  const indexes = [a, b, base].map(list => new Set(list.map(m => m.at)))
  const kept = [...a,...b].filter(m => !indexes[2].has(m.at) || indexes[0].has(m.at) && indexes[1].has(m.at))
  return validateMarks([...new Map(kept.map(m => [m.at, m])).values()].sort((x,y) => x.at - y.at))
}
export function findText(text, query) {
  const results = []
  if (!query) {
    return chapters(text)
  } else {
    for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + query.length)) {
      results.push({ at, label: text.slice(Math.max(0, at - 8), at + query.length + 30).replace(/\s+/g, ' ') })
      if (results.length === 200) break
    }
  }
  return results
}
/**
 * @typedef {{navigate: HTMLDialogElement, rulesPanel: HTMLDialogElement, rule: HTMLSelectElement,
 * applyRule: HTMLButtonElement, keyword: HTMLInputElement, chapterQuery: HTMLInputElement,
 * goPage: HTMLInputElement, seek: HTMLInputElement, pattern: HTMLInputElement}} NavigationControls
 */
/** @template {string} K
 * @param {K} id
 */
const $ = id => /** @type {K extends keyof NavigationControls ? NavigationControls[K] : HTMLElement} */ (document.getElementById(id))
let cachedBook, rows = []
export function contents(book,text,force=false) {
  if (book.type !== 'txt') return []
  if (force || cachedBook !== book) {
    const config = JSON.parse(records.getItem('toc:'+book.id) || '[]')
    rows = text.toc || chapters(text,...config)
    cachedBook = book
  }
  return rows
}
export function refreshMark(book) {
  const at = book.progress.page ?? book.progress.offset
  $('addMark').setAttribute('aria-pressed',String(marks(book.id).some(m=>m.at===at)))
}
export function navigation(current, jump, toast, flip,searchDocument) {
  const dialog = $('navigate'), list = $('entries')
  let reverse = false, mode
  let scanned=[]
  function draw(tab) {
    mode = tab
    const { book, text } = current()
    const query = $('keyword').value.trim()
    const all = contents(book,text)
    const active = all[chapterIndex(all,book.progress.offset)]
    const notes = JSON.parse(records.getItem('notes:'+book.id)||'[]')
    const entries = tab==='marks' ? marks(book.id) : tab==='notes' ? notes.filter(n=>!n.deleted).map(n=>({
      at:n.locator.txtOffset ?? n.locator.pdfPage ?? n.locator.cfi,label:n.quote.exact+'　'+n.note
    })) : tab==='search' && query ? (book.type!=='txt'||text.scan?scanned.slice():findText(text,query)) : all.filter(e=>e.label.includes($('chapterQuery').value))
    if(reverse) entries.reverse()
    for(const b of $('tabs').children) b.setAttribute('aria-pressed',String(b.getAttribute('data-tab')===tab))
    $('chapterTools').hidden = book.type!=='txt' || tab!=='contents'
    $('matches').textContent = entries.length+' 条'+(tab==='search' && entries.length===200?'（前 200 条）':'')
    list.replaceChildren()
    const spacer = document.createElement('section')
    spacer.style.height = entries.length*48+'px'
    list.append(spacer)
    const index = entries.indexOf(active)
    list.scrollTop = Math.max(0,index*48-list.clientHeight/2+24)
    const renderRows = () => {
      const start = Math.max(0,Math.floor(list.scrollTop/48)-4)
      list.querySelectorAll(':scope > div').forEach(el=>el.remove())
      entries.slice(start,start+Math.ceil(list.clientHeight/48)+9).forEach((entry,i)=>{
        const row = document.createElement('div')
        row.style.top=(start+i)*48+'px'
        const button=document.createElement('button')
        if(tab==='search' && query){
          const parts=entry.label.split(query)
          button.append(parts.shift())
          for(const part of parts){
            const mark=document.createElement('mark')
            mark.textContent=query
            button.append(mark,part)
          }
        }else button.textContent=entry.label
        button.style.paddingLeft=entry.depth ? '20px':'4px'
        if(entry===active) button.setAttribute('aria-current','true')
        button.onclick=()=>{ dialog.close(); jump(entry.cfi || entry.at) }
        row.append(button)
        if(tab==='marks') {
          const remove=document.createElement('button')
          remove.textContent='移除'
          remove.onclick=()=>{ saveMarks(book,entries.filter(m=>m!==entry)); draw('marks') }
          row.append(remove)
        }
        list.append(row)
      })
    }
    list.onscroll = renderRows
    renderRows()
  }
  function saveMarks(book,items) {
    records.setItem('marks:'+book.id,JSON.stringify(items))
    refreshMark(book)
  }
  $('navOpen').onclick=()=>{
    const {book}=current()
    if(!book) return
    const txt=book.type==='txt'
    $('jumpPage').hidden=book.type!=='pdf'
    $('findForm').hidden=false
    $('keyword').value=$('chapterQuery').value=''
    $('goPage').max=book.pageCount||1
    $('goPage').value=book.progress.page||1
    $('publicationContents').hidden=txt||book.type==='pdf'
    dialog.showModal()
    draw('contents')
  }
  $('tabs').onclick=e=>{ if(e.target instanceof HTMLElement && e.target.dataset.tab) draw(e.target.dataset.tab) }
  $('reverse').onclick=()=>{ reverse=!reverse; $('reverse').textContent=reverse?'倒序':'正序';draw(mode) }
  $('chapterQuery').oninput=()=>draw('contents')
  $('rules').onclick=()=>{
    const {book,text}=current()
    const [rule,pattern]=JSON.parse(records.getItem('toc:'+book.id)||'["smart",""]')
    $('rule').value=rule
    $('pattern').value=pattern
    let token=0,previewRows
    const preview=async()=>{
      const version=++token
      $('applyRule').disabled=true
      $('pattern').hidden=$('rule').value!=='custom'
      try {
        const config=[$('rule').value,$('pattern').value]
        const result=text.scan ? await text.scan(chunk=>chapters(chunk,...config)) : chapters(text,...config)
        if(version!==token) return
        previewRows=result
        $('hits').textContent=result.length+' 章'
        $('applyRule').disabled=false
      } catch { $('hits').textContent='正则表达式无效'; $('applyRule').disabled=true }
    }
    $('rule').onchange=$('pattern').oninput=preview
    $('applyRule').onclick=()=>{
      records.setItem('toc:'+book.id,JSON.stringify([$('rule').value,$('pattern').value]))
      if(text.scan) text.toc=previewRows
      contents(book,text,true)
      $('rulesPanel').close()
      draw('contents')
    }
    preview()
    $('rulesPanel').showModal()
  }
  $('findForm').onsubmit=async e=>{
    e.preventDefault()
    const {text,book}=current()
    const q=$('keyword').value.trim()
    $('matches').textContent='正在查找…'
    try {
      if(q && book.type!=='txt') scanned=await searchDocument(q)
      else if(text.scan && q) scanned=(await text.scan(chunk=>findText(chunk,q))).slice(0,200)
      if(current().book===book && dialog.open) draw(q?'search':'contents')
    } catch { $('matches').textContent='无法搜索该文档' }
  }
  $('jumpPage').onsubmit=e=>{e.preventDefault();dialog.close();jump(+$('goPage').value)}
  $('addMark').onclick=()=>{
    const {book,text}=current()
    const at=book.progress.page ?? book.progress.offset
    const entries=marks(book.id)
    const exists=entries.some(m=>m.at===at)
    if(!exists && entries.length>=2000) return toast('书签已达 2000 条')
    const label=book.type==='txt'?text.slice(at,at+34).trim()||'位置 '+at:'第 '+at+' 页'
    saveMarks(book,exists?entries.filter(m=>m.at!==at):entries.concat({at,label,cfi:book.progress.cfi}))
    toast(exists?'已移除书签':'已添加书签')
    if(dialog.open) draw('marks')
  }
  for(const delta of [-1,1]) $(delta<0?'prevChapter':'nextChapter').onclick=()=>{
    const {book,text}=current()
    const all=contents(book,text)
    const entry=all[chapterIndex(all,book.progress.offset)+delta]
    const view=/** @type {Element & {renderer:{nextSection?:Function,prevSection?:Function}}} */ (document.querySelector('foliate-view'))
    if(view) return delta>0?view.renderer.nextSection?.():view.renderer.prevSection?.()
    if(entry) jump(entry.at)
    else flip(delta)
  }
  $('seek').oninput=()=>{
    const {book,text}=current()
    const ratio=+$('seek').value/1000
    const rows=contents(book,text)
    const label=book.type==='txt'?rows[chapterIndex(rows,ratio*text.length)]?.label:'第 '+Math.max(1,Math.round(ratio*book.pageCount))+' 页'
    $('seekHint').hidden=false
    $('seekHint').textContent=(label||book.name)+' · '+(ratio*100).toFixed(1)+'%'
  }
  $('seek').onpointercancel=$('seek').onblur=()=>{$('seekHint').hidden=true}
  $('seek').onchange=()=>{
    $('seekHint').hidden=true
    const {book,text}=current()
    const fraction=+$('seek').value/1000
    jump(book.type==='txt'?Math.floor(fraction*text.length):Math.max(1,Math.round(fraction*book.pageCount)))
  }
}

export function exchange({ ids, expected, next }) {
  if (!Array.isArray(ids) || ids.some(id => !/^[a-f0-9-]{36}$/.test(id))) throw Error('书目无效')
  const snapshot = { settings: options(records), notes: ids.map(marks) }
  if(ids.every(id=>annotations(id))) snapshot.annotations=ids.map(annotations)
  if (!next) return snapshot
  if (JSON.stringify(expected) !== JSON.stringify(snapshot)) return { stale: true }
  const notes = next.notes.map(validateMarks)
  if (notes.length !== ids.length) throw Error('书签数量异常')
  if(next.annotations && snapshot.annotations) ids.forEach((id,i)=>replaceAnnotations(id,next.annotations[i]))
  else ids.forEach((id,i) => records.setItem('marks:' + id, JSON.stringify(notes[i])))
  if (next.settings) applyOptions(records, next.settings)
  return { ok: true }
}

export async function syncExtras(client, store, history, choose) {
  const remote = new Map((await client.list?.() || []).map(b => [b.id, b]))
  const books=await store.listBooks()
  const ids = books.filter(b => {
    const pc = remote.get(history.get('remote-' + b.id) || b.id)
    return client.list ? pc && pc.contentHash === b.contentHash : history.get(b.id)
  }).map(b => b.id)
  if(client.chunked){
    let result='same'
    for(const id of ids.length?ids:[null]){
      const side=await reconcile(id?[id]:[],result==='skip'?async()=>'skip':choose)
      if(side!=='same') result=side
    }
    return result
  }
  return reconcile(ids,choose)
  async function reconcile(ids,choose){
  const remoteIds = ids.map(id => history.get('remote-' + id) || id)
  const incremental=client.delta && ids.length===1 && !!annotations(ids[0])
  const pc = incremental ? await fetchDelta(client,remoteIds,history.get('annotations-'+ids[0])||[]) : await client.extras({ ids: remoteIds })
  const local = options(records)
  const base = history.get('settings')
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
  let side = 'same'
  if (!same(local, pc.settings)) {
    side = same(base, local) ? 'pc' : same(base, pc.settings) ? 'phone' : await choose()
  }
  const merged=pc.annotations && ids.every(id=>annotations(id)) ? ids.map((id,i)=>
    mergeAnnotations(annotations(id),validItems(pc.annotations[i],books.find(b=>b.id===id).contentHash),history.get('annotations-'+id)||[])) : null
  const notes = ids.map((id,i) => mergeMarks(marks(id), validateMarks(pc.notes[i]), history.get('marks-' + id) || []))
  if (!merged && side === 'same' && same(notes, pc.notes) && same(notes, ids.map(marks))) {
    ids.forEach((id,i) => history.set('marks-' + id, notes[i]))
    history.set('settings', local)
    return side
  }
  const next = { notes,...(merged?{annotations:merged}:{}), settings: side === 'phone' ? local : null }
  if(merged && side==='same' && same(merged,pc.annotations) && same(merged,ids.map(annotations))){
    ids.forEach((id,i)=>history.set('annotations-'+id,merged[i]))
    history.set('settings',local)
    return side
  }
  const answer = incremental && merged ? await sendDelta(client,remoteIds,pc,next) : await client.extras({ ids: remoteIds, expected: pc, next })
  if (!answer.ok) throw Error('电脑记录已更新，请重新同步')
  ids.forEach((id,i) => {
    if(merged) {
      replaceAnnotations(id,merged[i])
      history.set('annotations-'+id,merged[i])
    } else records.setItem('marks:' + id, JSON.stringify(notes[i]))
    history.set('marks-' + id, notes[i])
  })
  if (side === 'pc') applyOptions(records, pc.settings)
  if (side !== 'skip') history.set('settings', options(records))
  return side
  }
}
