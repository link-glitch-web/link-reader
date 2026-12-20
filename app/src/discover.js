import {emptyMessage} from './dress.js'
import { cover } from './shelf.js'
import {deadline,searchTerms,matchesBook} from './discovery-query.js'
import {bookKey,orderTitles,sourceId} from './catalog.js'
import {downloads} from './downloads.js'
import {parseSourcePage} from './source-parser.js'
import { Capacitor, registerPlugin } from '@capacitor/core'
import QRCode from 'qrcode'
import {searchURL,searchRequest,decodeSource,titleScore,sourceCandidates} from './sources.js'
import { webURL, opds } from './sources.js'

const $ = id => document.getElementById(id)
import { records } from './private-records.js'
import { save } from './study.js'
import { privateURL } from '../../shared/source-url.mjs'
import { route } from './shell.js'


function parseResults(task,signal){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./source-worker.js',import.meta.url),{type:'module'})
    const timer=setTimeout(()=>{worker.terminate();reject(Error('解析超时'))},3000)
    signal?.addEventListener('abort',()=>{clearTimeout(timer);worker.terminate();reject(signal.reason)},{once:true})
    worker.onmessage=e=>{clearTimeout(timer);worker.terminate();e.data.error?reject(Error(e.data.error)):resolve(e.data.result)}
    worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(Error('解析错误'))}
    worker.postMessage(task)
  })
}
let normalize
export function discover({ desktop, android, localNetwork, toast, add, reading, resume }) {
  const inbox = android && registerPlugin('Inbox')
  const hint = text => { $('sourceHint').textContent=$('catalogHint').textContent = text }
  const message = e => hint(e.message)
  let stored
  try{stored=JSON.parse(records.getItem('sources-v3') || '[]')}catch{stored=[]}
  if(!Array.isArray(stored))stored=[]
  const sources=stored.filter(s=>s && typeof s.url==='string' && (desktop||!s.desktopOnly))
  const guidance=()=>sources.length ? '请先在书源管理中启用自定义书源' :
    '还没有书源。请点上方「书源管理」导入自定义书源，或从本机导入书籍。'
  function showHint(){
    hint(sources.some(s=>!s.disabled)?'输入书名或作者搜索自定义书源':guidance())
  }
  async function staged(item) {
    try {
      const response = await fetch(Capacitor.convertFileSrc(item.uri))
      if (!response.ok) throw Error('临时文件不可用')
      return await response.blob()
    } finally { await inbox.release({ key:item.key }) }
  }
  let controller,started,serial=0
  function progress(done,total,bytes=done) {
    $('transferProgress').hidden=false
    $('downloadProgress').max=total||1
    if(total>0) $('downloadProgress').value=done
    else $('downloadProgress').removeAttribute('value')
    $('speed').textContent=Math.round(bytes/Math.max(1,performance.now()-started))+' KB/s'
  }
  function begin() {
    controller?.abort()
    controller=new AbortController()
    started=performance.now()
    return controller.signal
  }
  $('cancelDownload').onclick=()=>{controller?.abort();$('transferProgress').hidden=true;hint('已取消')}
  const onProgress=({id,done,total})=>{if(id===controller?.id && !controller.signal.aborted) progress(done,total)}
  desktop?.onDownload(onProgress)
  inbox?.addListener('progress',onProgress)
  async function request(value,small=true,lan=false,signal,init={}) {
    signal?.throwIfAborted()
    if(lan && !$('lan').checked) throw Error('请先允许连接私有书库')
    const url = lan ? privateURL(value) : webURL(value)
    const id=crypto.randomUUID()
    if(signal) {
      if(!small) controller.id=id
      signal.addEventListener('abort',()=>{desktop?.cancelDownload(id);inbox?.cancelDownload({id})},{once:true})
    }
    let blob
    if (desktop||inbox) {
      // Native cancellation can finish after the UI deadline.
      const native=desktop ? desktop.download(url,small,lan,id,init).then(bytes=>new Blob([bytes]))
        : inbox.download({url,small,lan,id,...init}).then(staged)
      if(!signal)blob=await native
      else {
        let abort
        const cancelled=new Promise((_,reject)=>{
          abort=()=>reject(signal.reason)
          signal.addEventListener('abort',abort,{once:true})
        })
        try{blob=await Promise.race([native,cancelled])}
        finally{signal.removeEventListener('abort',abort)}
      }
    }
    else {
      const response = await fetch(url,{credentials:'omit',redirect:init.redirect||'error',referrerPolicy:'no-referrer',method:init.method||'GET',
        ...(init.body?{body:init.body}:{}),...(init.headers?{headers:init.headers}:{}),
        signal:signal || AbortSignal.timeout(small?15000:90000)})
      if (!response.ok) throw Error('HTTP '+response.status)
      blob = await response.blob()
    }
    signal?.throwIfAborted()
    if (!blob.size || blob.size > (small ? 2097152 : 52428800)) throw Error('文件大小无效')
    return small ? decodeSource(await blob.arrayBuffer()) : blob
  }
  async function requestSource(source,value,small=true,lan=false,signal,init={}) {
    let last
    for(const url of sourceCandidates(source,value)){
      try{return {text:await request(url,small,lan,signal,init),url}}
      catch(e){
        last=e
        if(signal?.aborted)throw e
        if(/^HTTP (?:403|429)\b/.test(String(e?.message||e)))break
      }
    }
    throw last
  }
  function sourceFailure(e){
    return e?.name==='AbortError'?'请求超时':e?.message||'请求失败'
  }
  async function browse(url,lan=false) {
    const version=++serial
    searchController?.abort()
    viewingFavorites=false
    $('sourcePage').close()
    hint('正在读取目录…')
    const rows=opds(await request(url,true,lan),url,lan)
    if(version===serial)show(rows.map(r=>({...r,lan,sourceUrl:url})))
  }
  const filename=(title,type)=>title.replace(/[<>:"/\\|?*\r\n]/g,' ').slice(0,100)+'.'+type
  $('noticeUrl').onclick=()=>$('guide').showModal()
  const favorites=JSON.parse(records.getItem('catalogFavorites')||'[]')
  let viewingFavorites=false
  function star(button,row){
    const key=bookKey(row)
    const selected=favorites.some(item=>bookKey(item)===key)
    button.textContent=selected?'取消收藏':'加入收藏'
    button.setAttribute('aria-pressed',String(selected))
    button.onclick=()=>{
      const next=selected?favorites.filter(item=>bookKey(item)!==key):[{...row,rank:undefined,rules:undefined,sourceUrl:sourceId(row),serial:!!row.rules},...favorites]
      try{records.setItem('catalogFavorites',JSON.stringify(next))}
      catch{return toast('存储空间不足，未能更新收藏')}
      favorites.splice(0,favorites.length,...next)
      star(button,row)
      if(viewingFavorites)showFavorites()
    }
  }
  function showFavorites(){
    ++serial
    searchController?.abort()
    viewingFavorites=true
    show(favorites.map(item=>({...item,rules:item.serial?sources.find(s=>s.url===item.sourceUrl&&!s.disabled):null})))
    $('catalogHint').classList.toggle('skinEmpty',!favorites.length)
    hint(favorites.length?'我的收藏 · '+favorites.length+' 本':emptyMessage($('catalogHint'),'favorites','我的收藏还是空的，点开书籍后选择“加入收藏”'))
  }
  $('favorites').onclick=showFavorites
  $('profileFavorites').onclick=()=>{route('discover');showFavorites()}
  async function saveBook(row,file){
    const id=await add(new File([file],filename(row.title,'txt')),true)
    try{records.setItem('origin:'+id,JSON.stringify({title:row.title,url:row.url,source:sourceId(row)}))}
    catch{toast('书已入架，空间不足，未能记录书源')}
    return id
  }
  const trial=downloads(url=>request(url),parseResults,saveBook,toast,star,resume)
  async function readFileBook(row) {
    const signal=begin()
    try {
      hint('正在解析《' + row.title + '》的下载地址…')
      const html=await request(row.url,true,false,signal)
      const items=parseSourcePage({source:row.rules,text:html,url:row.url,kind:'file'}).items||[]
      const rank={epub:0,mobi:1,azw3:2,pdf:3,txt:4}
      const choices=items.map(item=>{
        const label=String(item.title||'').toLowerCase()
        const format=['epub','mobi','azw3','pdf','txt'].find(f=>label.includes(f))
        return format?{...item,format}:null
      }).filter(Boolean).sort((a,b)=>rank[a.format]-rank[b.format])
      if(!choices.length)throw Error('该来源暂无可用的电子书文件（EPUB/MOBI）')
      const pick=choices[0]
      hint('正在下载《' + row.title + '》' + pick.format.toUpperCase() + '…')
      const data=await request(pick.url,false,false,signal,{redirect:'follow'})
      const type=pick.format==='epub'?'application/epub+zip':pick.format==='pdf'?'application/pdf':pick.format==='txt'?'text/plain':'application/octet-stream'
      await add(new File([data],filename(row.title,pick.format),{type}))
      hint('已下载《' + row.title + '》')
    } catch(e) {
      if(!$('discover').hidden) message(e); else toast(e.message)
    } finally {
      $('transferProgress').hidden=true
    }
  }
  function show(rows) {
    $('catalogHint').classList.remove('skinEmpty')
    const list = $('results')
    list.scrollTop=0
    list.replaceChildren()
    hint(rows.length + ' 条结果 · 仅下载你有权使用的作品')
    const virtual=rows.length>60
    list.classList.toggle('virtual',virtual)
    let lastStart=-1
    const render=()=>{
    const rowHeight = 112
    const first=virtual?Math.max(0,Math.floor(list.scrollTop/rowHeight)-2):0
    if(first===lastStart)return
    lastStart=first
    const end=virtual?Math.min(first+24,rows.length):rows.length
    const spacer=h=>{const el=document.createElement('div');el.style.height=h+'px';list.append(el)}
    list.replaceChildren()
    if(virtual) spacer(first*rowHeight)
    for (const row of rows.slice(first,end)) {
      const button = document.createElement('button')
      const name = document.createElement('strong')
      name.textContent = row.title
      const source = document.createElement('small')
      source.textContent = row.folder ? '打开目录 →' : [row.author,row.source || new URL(row.url).hostname,row.rules?.ruleFile?'免费下载 →':row.rules?'目录 · 阅读 · 下载 →':'下载入架 ↓'].filter(Boolean).join(' · ')
      const details = document.createElement('span')
      details.className = 'catalog-details'
      details.append(name, source)
      if (typeof (row.intro || row.description) === 'string') {
        const intro = document.createElement('small')
        intro.textContent = row.intro || row.description
        details.append(intro)
      }
      if (row.rank && row.rank <= 3) {
        const rank = document.createElement('span')
        rank.className = 'catalog-rank'
        rank.textContent = '第 ' + row.rank + ' 名'
        details.append(rank)
      }
      if (!row.folder) button.append(cover({ type: row.format || '', author: row.author }, row.title))
      button.append(details)
      const openBook = async () => {
        button.disabled = true
        try {
          if(row.serial&&!row.rules)throw Error('请先在书源管理中启用原书源')
          if (row.folder) return await browse(row.url,row.lan)
          const signal=begin()
          if(row.rules?.ruleFile)return await readFileBook(row)
          if(row.rules)return await trial(row)
          const type = row.format || new URL(row.url).pathname.split('.').pop().toLowerCase()
          if (!['txt','pdf','epub'].includes(type)) throw Error('仅支持 TXT / PDF / EPUB 文件直链')
          hint('正在下载《' + row.title + '》…')
          progress(0,0)
          const data=await request(row.url,false,row.lan,signal)
          signal.throwIfAborted()
          const head = await data.slice(0,512).text()
          if (type==='txt' && /<html|<!doctype html/i.test(head) || type==='epub' && !head.startsWith('PK')) throw Error('此链接不是书籍文件')
          route()
          await add(new File([data],filename(row.title,type)))
        } catch (e) { if (!$('discover').hidden) message(e); else toast(e.message) }
        finally { button.disabled=false; $('transferProgress').hidden=true }
      }
      button.onclick = () => {
        if(row.folder || row.rules?.ruleToc) return openBook()
        $('fileTitle').textContent=row.title
        $('fileInfo').textContent=[row.author,row.source,row.intro||row.description].filter(Boolean).join(' · ')
        star($('fileStar'),row)
        $('fileSave').onclick=()=>{ $('fileDetail').close(); openBook() }
        $('fileDetail').showModal()
      }
      const line=document.createElement('div')
      line.className='catalog-row'
      line.append(button)
      if(viewingFavorites&&!row.folder){
        if(row.rules?.ruleToc){
          const save=document.createElement('button')
          save.textContent='下载入架'
          save.onclick=()=>{trial.enqueue(row);$('downloads').scrollIntoView({block:'nearest'})}
          line.append(save)
        }
        const favorite=document.createElement('button')
        favorite.className='star'
        favorite.dataset.key=bookKey(row)
        star(favorite,row)
        line.append(favorite)
      }
      list.append(line)
    }
    if(virtual) spacer((rows.length-end)*rowHeight)
    }
    list.onscroll=virtual?render:null
    render()
  }
  function chips(id,labels,action){
    $(id).replaceChildren(...labels.map(label=>{
      const b=document.createElement('button')
      b.textContent=label
      b.onclick=()=>action(label)
      return b
    }))
  }
  const history=JSON.parse(records.getItem('lookupHistory')||'[]')
  function filters(){
    const box=$('history')
    box.replaceChildren()
    if(!history.length)return
    function remove(i,count=1){
      history.splice(i,count)
      records.setItem('lookupHistory',JSON.stringify(history))
      filters()
    }
    const clear=document.createElement('button')
    clear.textContent='清空'
    clear.onclick=()=>remove(0,history.length)
    box.append('最近搜索',clear,document.createElement('br'))
    history.forEach((q,i)=>{
      const chip=document.createElement('span'),search=document.createElement('button'),del=document.createElement('button')
      search.textContent=q
      search.onclick=()=>{$('lookupText').value=q;$('lookup').requestSubmit()}
      del.textContent='×'
      del.setAttribute('aria-label','删除搜索记录 '+q)
      del.onclick=()=>remove(i)
      chip.append(search,del)
      box.append(chip)
    })
  }
  filters()
  let searchController,searching=false
  $('discover').addEventListener('exitsearch',e=>{
    if(!viewingFavorites&&!$('lookupText').value&&document.activeElement!==$('lookupText')&&!searching)return
    e.preventDefault()
    ++serial
    searchController?.abort()
    viewingFavorites=false
    searching=false
    $('lookupText').value=''
    $('lookupText').blur()
    show([])
    showHint()
  })
  async function lookup(context=null) {
    if(!context){
      searching=true
      viewingFavorites=false
    }
    searchController?.abort()
    const search=searchController=new AbortController()
    const version=++serial
    if(!sources.some(s=>!s.disabled)){
      if(context)$('switchHint').textContent=guidance()
      else {show([]);showHint()}
      return
    }
    normalize ??= (await import('opencc-js')).Converter({from:'tw',to:'cn'})
    const terms=searchTerms(normalize(context?.title||$('lookupText').value))
    const query=terms[0]||''
    if(version!==serial) return
    const local=sources.filter(s=>!s.disabled).flatMap(s=>(s.books||[]).map(b=>({...b,sourceUrl:s.url,source:s.name})))
    const rows = local.filter(b => !query||matchesBook(b,terms,normalize))
    function displayRows(done=false){
      const ordered=orderTitles(rows,normalize)
      if(!context){
        const top=$('results').scrollTop
        show(ordered)
        $('results').scrollTop=top
        if(!done)hint('正在搜索更多书源…')
        return
      }
      const choices=ordered.filter(row=>row.rules?.ruleToc&&normalize(row.title.trim())===normalize(context.title.trim())&&
        !(context.origin?.url===row.url&&context.origin.source===sourceId(row)))
      $('switchHint').textContent='《'+context.title+'》 · '+(done?(choices.length?'选择来源继续阅读':'未找到其他同名书源，请稍后重试'):'正在查找其他来源…')
      $('choices').replaceChildren(...choices.map(row=>{
        const b=document.createElement('button')
        b.textContent=[row.source,row.author].filter(Boolean).join(' · ')
        b.onclick=async()=>{
          ++serial
          searchController.abort()
          b.disabled=true
          $('switchHint').textContent='正在读取目录…'
          try{
            await trial(row,context)
            if(!context.closed)$('switchHint').textContent='《'+context.title+'》 · 选择来源继续阅读'
          }
          catch(e){$('switchHint').textContent=e.message+'，请重试或选择其他来源'}
          finally{b.disabled=false}
        }
        return b
      }))
    }
    displayRows()
    const queue = sources.filter(s => !s.disabled && ((s.failures||0)<3 || Date.now()-(s.failedAt||0)>60000) && s.searchUrl && query)
    const seen=new Set(rows.map(bookKey))
    let failed = 0
    async function worker() {
      while(queue.length && version===serial) {
        const s = queue.shift()
        try {
          const signal=deadline(search.signal,4800)
          for(const term of terms){
            const req=searchRequest(s,term)
            const fetched=await requestSource(s,req.url,true,false,signal,req)
            const body=fetched.text
            if(version!==serial)return
            const found=await parseResults({source:s,text:body,url:fetched.url,kind:"search"},signal)
            if(version!==serial)return
            const previous=rows.length
            for(const b of found){
              if((s.ruleSearch.index||s.ruleSearch.matchTitle)&&!matchesBook(b,terms,normalize))continue
              const key=bookKey({...b,sourceUrl:s.url})
              if(seen.has(key))continue
              seen.add(key)
              rows.push({...b,sourceUrl:s.url,source:s.name,rules:(s.ruleToc||s.ruleFile)?s:null})
            }
            if(rows.length!==previous)displayRows()
            if(found.some(b=>titleScore(normalize(b.title),term)))break
          }
          s.failures=0
        } catch { if(search.signal.aborted)return;failed++;s.failedAt=Date.now();s.failures=(s.failures||0)+1 }
      }
    }
    await Promise.all(Array.from({ length:Math.min(12,queue.length) },worker))
    if(version!==serial) return
    renderSources()
    displayRows(true)
    if (!context&&failed&&!rows.length) hint('未找到结果 · '+failed+' 个来源未响应')
  }
  $('switchSource').onclick=()=>{
    $('more').close()
    const context=reading()
    $('choices').replaceChildren()
    $('switchHint').textContent='正在查找其他来源…'
    $('alternatives').showModal()
    $('alternatives').onclose=()=>{
      context.closed=true
      ++serial
      searchController?.abort()
    }
    lookup(context).catch(e=>{$('switchHint').textContent=e.message})
  }
  function renderSources() {
    records.setItem('sources-v3',JSON.stringify(sources))
    $('sources').replaceChildren()
    if(!sources.length)showHint()
    for(const group of new Set(sources.map(s=>s.group||'自定义'))) {
      const items=sources.filter(s=>(s.group||'自定义')===group)
      const toggle=document.createElement('button')
      const enabled=items.some(s=>!s.disabled)
      toggle.textContent=group+' · '+(enabled?'停用组':'启用组')
      toggle.onclick=()=>{for(const s of items) s.disabled=enabled;renderSources();lookup()}
      $('sources').append(toggle)
    }
    for (const s of sources) {
      const row = document.createElement('div')
      const button = document.createElement('button')
      button.textContent = ((s.failures||0)>=3?'🔴 ':s.failures?'🟡 ':'🟢 ')+s.name
      button.disabled = !!(s.disabled || s.books || s.searchUrl)
      button.onclick = () => browse(s.url,s.lan).catch(message)
      const del = document.createElement('button')
      del.textContent='移除'
      del.onclick = () => { localStorage.setItem("removed:"+s.url,"1");sources.splice(sources.indexOf(s),1); renderSources(); lookup() }
      const toggle=document.createElement('button')
      toggle.textContent=s.disabled?'启用':'停用'
      toggle.onclick=()=>{s.disabled=!s.disabled;renderSources();lookup()}
      row.append(button,toggle,del)
      $('sources').append(row)
    }
  }
  $('lookup').onsubmit = e => { e.preventDefault()
    const q=$('lookupText').value.trim().slice(0,80)
    if(q){history.splice(0,history.length,...[...new Set([q,...history])].slice(0,8));records.setItem('lookupHistory',JSON.stringify(history));filters()}
    lookup().catch(message) }
  async function subscribe(text) {
    if(text.startsWith('linkreader://import/bookSource?')) text=new URL(text).searchParams.get('src')
    let imported,subscription
    if(/^https?:/i.test(text)) {
      let url
      try {url=webURL(text)} catch {
        if(!$('lan').checked) throw Error('请先允许连接私有书库')
        url=privateURL(text)
        await localNetwork?.requestAccess()
        opds(await request(url,true,true),url,true)
        imported=[{url,name:new URL(url).host,lan:true,group:'私有书库'}]
      }
      if(!imported) {
        subscription=url
        const body=await request(url)
        text=body.trimStart().startsWith('<') || /"(navigation|publications)"\s*:/.test(body)?JSON.stringify({url}):body
      }
    }
    imported ??=await parseResults({kind:'subscription',text})
    for(const s of imported) {
      const old=sources.findIndex(o=>o.url===s.url)
      if(old>=0) sources.splice(old,1)
      sources.push({...s,subscription})
    }
    renderSources()
  }
  $('sourceFile').onchange=async e=>{
    try{const file=e.target.files[0];if(!file)return;if(file.size>16777216)throw Error('文件过大');await subscribe(await file.text());showHint();$('sourceHint').textContent='导入成功'}
    catch(error){message(error)}
  }
  $('subscribe').onclick=async()=>{
    try {await subscribe($('sourceText').value.trim());$('sourceText').value='';await lookup()}
    catch(e){message(e)}
  }
  $('refreshSources').onclick=async()=>{
    for(const url of new Set(sources.map(s=>s.subscription).filter(Boolean))) {
      try {await subscribe(url)} catch(e) {return message(e)}
    }
    await lookup()
  }
  $('exportSources').onclick=()=>save(new Blob([JSON.stringify(sources.filter(s=>!s.lan),null,2)]),'书源.json').catch(message)
  $('testSources').onclick=async()=>{
    const results=[]
    for(const s of sources) {
      const t=performance.now()
      try {await request(s.url,true,s.lan);s.failures=0;results.push(s.name+' '+Math.round(performance.now()-t)+' ms')}
      catch {s.failures=(s.failures||0)+1;results.push(s.name+' 未响应')}
      renderSources()
      hint(results.join(' · '))
    }
  }
  renderSources()
  showHint()
  if (!android) {
    $('wifi').onclick=()=>toast('请在手机端打开 Wi-Fi 网页传书，再用电脑浏览器访问手机显示的地址')
    return
  }
  let pending = Promise.resolve()
  inbox.addListener('incoming', item => {
    pending = pending.then(async () => {
      if (!confirm('接收《'+item.name+'》并加入书架？')) return inbox.release({key:item.key})
      const data = await staged(item)
      await add(new File([data],item.name))
    }).catch(e => toast(e.message))
  })
  inbox.addListener('failed', () => toast('无法读取分享的书籍，请检查文件格式和大小'))
  $('wifi').hidden = false
  $('wifi').onclick = async () => {
    try {
      await localNetwork.requestAccess()
      const { url } = await inbox.start()
      $('wifiURL').textContent=url
      $('wifiQr').src = await QRCode.toDataURL(url)
      $('transfer').showModal()
    } catch (e) { inbox.stop(); message(e) }
  }
  $('transfer').onclose = () => inbox.stop()
}
