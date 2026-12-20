import {emptyMessage} from './dress.js'
import { cover, coverDesigns } from './shelf.js'
import { setCustomCover } from './custom-cover.js'
import { dayKey,duration } from './reading-time.js'
import { records,browserRecords } from './private-records.js'
const $ = id => document.getElementById(id)
export function editText(title,value='') {
  const dialog=$('editor')
  $('editorTitle').textContent=title
  $('editorText').value=value
  dialog.returnValue=''
  dialog.showModal()
  return new Promise(resolve=>dialog.addEventListener('close',()=>{
    resolve(dialog.returnValue==='save'?$('editorText').value:null)
  },{once:true}))
}
let filter = '全部'
const prop = (book, name) => records.getItem('shelf-' + name + book.id)
export function filterShelf(books) {
  return books.filter(b => {
    const ratio = b.type === 'txt' ? b.progress.offset / b.textLength : b.progress.page / b.pageCount
    const status = prop(b,'done') ? '已读完' : !b.lastOpenedAt ? '未读' : (b.progress.visible ?? ratio*100) >= 100 ? '已读完' : '在读'
    return filter === '全部' || filter === status || filter === prop(b, 'group')
  }).sort((a,b) => Number(!!prop(b,'pin')) - Number(!!prop(a,'pin')))
}
export function bookMenu(button, book, actions, refresh, chooseBinding, select) {
  let timeout, start, held = false
  function menu() {
    clearTimeout(timeout)
    held = true
    const dialog = $('actions')
    const section = dialog.querySelector('section')
    section.replaceChildren()
    function add(label, action, redraw = true) {
      const el = document.createElement('button')
      el.textContent = label
      el.onclick = async () => { await action(); if (redraw) refresh() }
      section.append(el)
    }
    const done=prop(book,'done')
    add(done?'取消已读标记':'标记已读完',()=>records.setItem('shelf-done'+book.id,done?'':String(Date.now())))
    add('更换封面', () => {
      dialog.close()
      const sheet = $('coverPicker'), input = $('bookCoverFile')
      const current = button.querySelector('.book-cover')
      const name = button.querySelector('strong').textContent
      const status = $('coverStatus')
      const custom = !!current.querySelector('.custom-cover')
      $('resetCover').hidden = !custom
      status.textContent = custom ? '正在使用自定义图片' : name
      async function change(action) {
        if (sheet.inert) return
        sheet.inert = true
        try {
          await action()
          await refresh()
          sheet.close()
        } catch {
          status.textContent = '更换失败，请检查图片格式或剩余空间后重试。'
        } finally { sheet.inert = false }
      }
      input.onchange = () => {
        const file = input.files[0]
        input.value = ''
        if (file) change(() => setCustomCover(book.id, file))
      }
      $('uploadCover').onclick = () => input.click()
      $('resetCover').onclick = () => change(() => setCustomCover(book.id))
      $('bindingGrid').replaceChildren(...coverDesigns.map((label, index) => {
        const option = document.createElement('button')
        option.setAttribute('aria-pressed', String(!custom && !current.querySelector('img') && Number(current.dataset.style) === index))
        option.append(cover({ ...book, coverStyle: index }, name), label)
        option.onclick = () => change(async () => {
          await chooseBinding(book, index)
          await setCustomCover(book.id)
        })
        return option
      }))
      sheet.showModal()
      sheet.scrollTop = 0
    }, false)
    add('预览封面', () => {
      dialog.close()
      const preview = $('coverPreview')
      const title = $('coverTrialTitle')
      const original = button.querySelector('.book-cover')
      const name = button.querySelector('strong').textContent
      title.value = name
      title.oninput = () => $('coverPreviewArt').replaceChildren(title.value.trim() === name
        ? original.cloneNode(true)
        : cover({ type: book.type, author: book.author }, title.value.trim() || name))
      title.oninput()
      preview.showModal()
    }, false)
    if (select) add('多选', select)
    const pin = prop(book, 'pin')
    add(pin ? '取消置顶' : '置顶', () => records.setItem('shelf-pin' + book.id, pin ? '' : '1'))
    add('分组', async () => {
      const group = await editText('输入分组名，留空取消分组', prop(book,'group') || '')
      if (group !== null) records.setItem('shelf-group' + book.id, group.trim().slice(0,20))
      groups()
    })
    for (const el of actions) {
      if (el.classList.contains('delete-book')) el.textContent = '移出书架'
      section.append(el)
    }
    section.onclick = () => dialog.close()
    if (!dialog.open) dialog.showModal()
  }
  button.setAttribute('aria-haspopup','dialog')
  button.onkeydown = e => {
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault()
      if ($('batch').hidden) menu()
    }
  }
  button.oncontextmenu = e => {
    e.preventDefault()
    if(held || !$('batch').hidden) return
    menu()
  }
  button.onpointerdown = e => { held = false; start = e; if (e.button === 0 && $('batch').hidden) timeout = setTimeout(select && e.pointerType !== 'touch' ? ()=>{held=true;select()} : menu, 460) }
  // WebView can retarget the compatibility click to the newly opened dialog.
  button.addEventListener('touchend', event => {
    if (held && event.cancelable) event.preventDefault()
  }, { passive:false })
  button.onpointermove = e => { if (start && Math.hypot(start.clientX-e.clientX,start.clientY-e.clientY)>9) clearTimeout(timeout) }
  button.onpointerup = button.onpointercancel = button.onpointerleave = () => clearTimeout(timeout)
  button.addEventListener('click', e => { if (held) { e.stopImmediatePropagation(); held = false } }, true)
}
export function groups() {
  $('chips').querySelectorAll('.group').forEach(b => b.remove())
  for (const value of new Set(Object.keys(localStorage).filter(k => k.startsWith('shelf-group')).map(k => records.getItem(k)).filter(Boolean))) {
    const button = document.createElement('button')
    button.className = 'group'
    button.textContent = value
    $('listMode').before(button)
  }
}
export function route(page='home'){
  for(const id of ['discover','account']) $(id).hidden=id!==page
  for(const el of document.querySelectorAll('.shelf-header,.shelf-content')) el.hidden=page!=='home'
  for(const b of $('rail').children) b.classList.toggle('active',(b.dataset.open||b.id) === (page==='home'?'homeTab':page))
  if(page==='discover') $('discover').dispatchEvent(new Event('browse'))
  if(page==='account') $('account').dispatchEvent(new Event('profile'))
}
export function shell(refresh,books,recycle,refreshShelf) {
  groups()
  const columns = $('gridColumns')
  const applyColumns = () => {
    $('bookList').dataset.columns = columns.value
    records.setItem('shelf-columns', columns.value)
  }
  columns.value = records.getItem('shelf-columns') || 'auto'
  columns.onchange = applyColumns
  applyColumns()
  $('chips').onclick = e => {
    if (e.target.tagName !== 'BUTTON') return
    if (e.target.id === 'listMode') {
      e.target.textContent = $('bookList').classList.toggle('rows') ? '宫格' : '列表'
      return
    }
    filter = e.target.textContent
    for (const el of $('chips').children) el.setAttribute('aria-pressed', String(el === e.target))
    refresh()
  }
  $('homeTab').onclick=()=>route()
  route()
  const status=$('trashStatus')
  async function changeTrash(action='list',id){
    if(['delete','empty'].includes(action)&&!confirm(action==='empty'?'彻底清空回收站？此操作无法撤销。':'彻底删除这本书？此操作无法撤销。'))return
    try{
      const items=await recycle(action,id)
      if(action==='restore')await refreshShelf()
      $('trashRows').replaceChildren()
      $('emptyTrash').disabled=!items.length
      status.classList.toggle('skinEmpty',!items.length)
      status.textContent=items.length?'':emptyMessage(status,'trash','回收站是空的')
      for(const item of items){
        const row=document.createElement('div')
        const label=document.createElement('span')
        label.textContent=item.name+' · 剩余 '+Math.ceil(7-(Date.now()-item.removedAt)/86400000)+' 天'
        row.append(label)
        for(const [op,text] of [['restore','恢复'],['delete','彻底删除']]){
          const button=document.createElement('button')
          button.textContent=text
          button.onclick=()=>changeTrash(op,item.id)
          row.append(button)
        }
        $('trashRows').append(row)
      }
    }catch(error){status.textContent='操作未完成：'+error.message}
  }
  $('trashOpen').onclick=()=>{$('trash').showModal();changeTrash()}
  $('emptyTrash').onclick=()=>changeTrash('empty')
  $('clearCache').onclick=async()=>{
    let db
    try{
      db=await browserRecords()
      for(const prefix of ['cover:','index:','source:'])await db.cache(prefix,true)
      status.textContent='已清理缓存，书籍和笔记不受影响。'
    }catch{status.textContent='缓存清理失败，请重试。'}
    finally{db?.close()}
  }
  $('account').addEventListener('profile',()=>{
    const {days}=JSON.parse(records.getItem('link-reading-time-v1')||'{"days":{}}')
    const date=new Date(),year=date.getFullYear()
    let streak=0
    if(!days[dayKey(date)]) date.setDate(date.getDate()-1)
    while(days[dayKey(date)]){streak++;date.setDate(date.getDate()-1)}
    const count=books().filter(b=>new Date(+records.getItem('shelf-done'+b.id)).getFullYear()===year).length
    const stats = [
      ['累计阅读', duration(Object.values(days).reduce((a,b)=>a+b,0))],
      ['连续阅读', streak + ' 天'],
      ['今年读完', count + ' 本']
    ]
    $('profileStats').replaceChildren(...stats.map(([label, value]) => {
      const item = document.createElement('span')
      const number = document.createElement('strong')
      number.textContent = value
      item.append(number, label)
      return item
    }))
  })
  $('ack').onclick=()=>{records.setItem('noticeSeen',$('headline').dataset.id||'4');$('notice').open=false;$('notice').classList.remove('new')}
  $('notice').classList.toggle('new',records.getItem('noticeSeen')!==$('headline').dataset.id)
  document.querySelectorAll('[data-click],[data-open]').forEach(el => {
    if (el.dataset.click === 'syncToggle' && $('syncToggle').hidden) el.hidden = true
    el.onclick = () => {
      if (el.dataset.click !== 'fontFile') el.closest('dialog')?.close()
      if(['discover','account'].includes(el.dataset.open)) return route(el.dataset.open)
      if(el.dataset.click === 'syncToggle') route()
      if (el.dataset.open) $(el.dataset.open).showModal()
      else $(el.dataset.click).click()
    }
  })
  document.querySelectorAll('dialog').forEach(dialog => {
    const close = dialog.querySelector('.done')
    if (close) { close.textContent = '×'; close.setAttribute('aria-label','关闭') }
    if (dialog.id === 'importResult') return
    let point
    dialog.addEventListener('touchstart', e => { point = dialog.scrollTop === 0 ? e.touches[0].clientY : null }, { passive:true })
    dialog.addEventListener('touchend', e => { if (point != null && e.changedTouches[0].clientY - point > 80) dialog.close('skip') })
    dialog.addEventListener('click', e => {
      const rect = dialog.getBoundingClientRect()
      if (e.target === dialog && (e.clientY < rect.top || e.clientY > rect.bottom || e.clientX < rect.left || e.clientX > rect.right)) { dialog.close('skip'); $('readerView').classList.add('quiet') }
    })
  })
}
