import {bindAppearance} from './appearance.js'
import { tapAction } from './viewport.js'
import { records } from './private-records.js'
import { createClock, dayKey, duration } from './reading-time.js'

const $ = id => document.getElementById(id)
const get = (name, fallback) => records.getItem('link-' + name) || fallback
const set = (name, value) => records.setItem('link-' + name, value)
const mark = (buttons, value) => buttons.forEach(el => el.setAttribute('aria-pressed', String(el.dataset.art === value)))

async function wallpaper(action) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('link-wallpaper', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('images')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('images', 'readwrite')
      const request = action(tx.objectStore('images'))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}

export function settings({ reflow, changeFlow, flip, book, toast }) {
  const clock = createClock(records)
  navigator.getBattery?.().then(battery=>{
    const update = () => { $('edgeBattery').textContent = Math.round(100 * battery.level) + '% 电量' }
    battery.addEventListener('levelchange',update)
    update()
  }).catch(()=>{})
  const edge = {
    chapter: 'chapterHeader', time: 'edgeTime', battery: 'edgeBattery',
    total: 'edgeTotalProgress', 'chapter-progress': 'edgeChapterProgress'
  }
  for (const control of $('edgeOptions').querySelectorAll('input')) {
    const field = control.dataset.edge
    const key = 'reader-edge-' + field
    const node = $(edge[field])
    control.checked = get(key, control.checked ? 'on' : 'off') === 'on'
    const apply = () => { node.classList.toggle('edge-disabled', !control.checked) }
    control.onchange = () => { set(key, control.checked ? 'on' : 'off'); apply() }
    apply()
  }
  const updateTime = () => { $('edgeTime').textContent = new Date().toTimeString().slice(0, 5) }
  updateTime()
  let reading = null
  let paused = false
  function syncClock() {
    const visible = !paused && !document.hidden && !$('layout').open
    clock.read(visible ? reading : null)
    $('today').textContent = '今日 ' + duration(clock.stats.days[dayKey(new Date())])
  }
  let samples=[]
  function begin(item) {
    reading=item
    samples=[]
    $('remaining').textContent=''
    syncClock()
  }
  setInterval(()=>{
    if(reading?.type!=='txt' || paused || document.hidden) return
    const now=Date.now(),at=reading.progress.offset
    const previous=samples.at(-1)
    if(previous && (at<previous.at || at-previous.at>4000)) samples=[]
    samples=samples.filter(s=>now-s.now<=600000)
    samples.push({now,at})
    const first=samples[0], delta=at-first.at
    $('remaining').textContent=delta>0 && now-first.now>=30000 && reading.progress.visible<100?
      '预计还需 '+duration((reading.textLength-at)*(now-first.now)/delta):''
  },5000)
  function pause(value) { paused = value; syncClock() }
  document.addEventListener('visibilitychange', syncClock)
  window.addEventListener('pagehide', () => pause(true))
  window.addEventListener('pageshow', () => pause(false))
  for (const name of ['pointerdown', 'keydown', 'wheel', 'touchmove']) {
    $('readerView').addEventListener(name, clock.interact, { passive: true })
  }
  setInterval(() => {
    clock.tick()
    updateTime()
    $('today').textContent = '今日 ' + duration(clock.stats.days[dayKey(new Date())])
  }, 10000)
  syncClock()
  function rows(id, values) {
    const list = $(id)
    list.replaceChildren()
    if (!values.length) list.textContent = '还没有阅读记录'
    for (const [name, time] of values) {
      const row = document.createElement('div')
      const label = document.createElement('span')
      const value = document.createElement('strong')
      label.textContent = name
      value.textContent = duration(time)
      row.append(label, value)
      list.append(row)
    }
  }
  function stats() {
    const now = new Date()
    const values = Array.from({ length:365 }, (_,i) => {
      const day = dayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-364+i))
      return { day, time:clock.stats.days[day] || 0 }
    })
    const today=values.at(-1).time
    const target=Number($('goal').value)*60000
    const pct=Math.min(100,Math.floor(100*today/target))
    $('goalRing').style.setProperty('--goal',pct+'%')
    $('goalRing').textContent=pct+'%'
    $('goalToday').textContent='今日 '+duration(today)
    let streak=0
    for(let i=today?364:363;i>=0 && values[i].time;i--) streak++
    const week=values.slice(-((now.getDay()+6)%7+1)).reduce((n,d)=>n+d.time,0)
    $('streak').textContent='连续 '+streak+' 天 · 本周 '+duration(week)
    const peak = Math.max(60000,...values.slice(-7).map(d => d.time))
    $('week').dataset.peak=values.slice(-7).some(d=>d.time)?duration(peak):''
    $('heat').replaceChildren()
    $('week').replaceChildren()
    values.forEach(({day,time},i) => {
      const cell = document.createElement('i')
      cell.title = day + ' · ' + duration(time)
      if (time) cell.style.opacity = 'max(var(--heat-min,.35), ' + Math.min(1,.35 + time/3600000) + ')'
      else cell.style.opacity = .08
      $('heat').append(cell)
      if (i >= 358) {
        const bar = document.createElement('button')
        bar.title = cell.title
        bar.textContent = day.slice(-2)
        bar.style.setProperty('--bar',Math.round(74*time/peak)+'px')
        bar.onclick=()=>{ $('week').dataset.value=cell.title }
        $('week').append(bar)
      }
    })
    $('week').dataset.value=''
    if(!values.slice(-7).some(d=>d.time)) $('week').textContent='今天，翻开一本书吧'
    const days = Object.entries(clock.stats.days).sort(([a], [b]) => b.localeCompare(a))
    const total = days.reduce((sum, [, time]) => sum + time, 0)
    $('summary').textContent = '读过 ' + days.length + ' 天　·　累计 ' + duration(total)
    rows('dayRows', days)
    rows('bookRows', Object.values(clock.stats.books).sort((a, b) => b.total - a.total).map(b => [b.name, b.total]))
  }
  $('goal').value=get('goal','30')
  $('goal').onchange=()=>{set('goal',$('goal').value);stats()}
  $('statsButton').onclick = () => { stats(); $('stats').showModal() }
  $('clearStats').onclick = () => {
    if (confirm('清空本机全部阅读时长？书籍和阅读位置会保留。')) { clock.clear(); stats(); syncClock() }
  }
  document.querySelectorAll('.done').forEach(button => { button.onclick = () => button.closest('dialog').close() })
  bindAppearance(records)
  $('settings').onclick = () => {
    $('txtControls').hidden=$('textOptions').hidden=book()?.type==='pdf'
    $('fontValue').textContent=get('font-size','18')
    $('layout').dataset.theme=book()?$('readerView').dataset.theme:document.documentElement.dataset.theme
    $('layout').showModal()
    $('layout').scrollTop = 0
    syncClock()
  }
  $('layout').onclose = syncClock
  for (const [key, fallback] of [['spacing', 20], ['margin', 20], ['veil', 10]]) {
    const input = $(key)
    input.value = get(key, fallback)
    function apply() {
      if (key === 'veil') {
        $('txtReader').style.setProperty('--veil', input.value / 100)
        $('veilValue').textContent = input.value + '%'
        return
      }
      const value = key === 'spacing' ? input.value / 10 : input.value + 'px'
      $('txtContent').style.setProperty('--' + key, value)
      $(key + 'Value').textContent = value
    }
    apply()
    input.oninput = () => { apply(); set(key, input.value); if (key === 'veil') updateInk(); else reflow() }
  }

  let url
  const walls = document.querySelectorAll('#walls button')
  function wall(value) {
    if (value === 'own' && !url) { $('wallFile').click(); return }
    $('txtReader').dataset.art = value
    $('veilLabel').hidden = value === 'plain'
    mark(walls, value)
    set('wall', value)
  }
  function setImage(blob) {
    if (url) URL.revokeObjectURL(url)
    url = blob && URL.createObjectURL(blob)
    document.documentElement.style.setProperty('--own', url ? 'url(' + url + ')' : 'none')
    $('removeWall').hidden = !url
  }
  const initial = get('wall', 'plain')
  if (initial !== 'own') wall(initial)
  wallpaper(store => store.get('own')).then(blob => {
    if (blob && !url) setImage(blob)
    if (get('wall') === 'own') wall(blob ? 'own' : 'plain')
  }).catch(() => toast('自选壁纸暂不可用'))
  walls.forEach(button => { button.onclick = () => wall(button.dataset.art) })
  $('chooseWall').onclick = () => $('wallFile').click()
  $('wallFile').onchange = async event => {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) throw Error()
      const bitmap = await createImageBitmap(file)
      bitmap.close()
      await wallpaper(store => store.put(file, 'own'))
      setImage(file)
      wall('own')
      $('wallHint').textContent = '图片已保存在本机'
    } catch { $('wallHint').textContent = '请选择 12 MB 以内可读取的 JPG、PNG 或 WebP 图片，并检查存储空间。' }
  }
  $('removeWall').onclick = async () => {
    try {
      await wallpaper(store => store.delete('own'))
      setImage(null)
      wall('plain')
      $('wallHint').textContent = '自选壁纸已移除'
    } catch { $('wallHint').textContent = '移除失败，请重试' }
  }
  const ink = $('ink')
  function updateInk() {
    const theme = $('readerView').dataset.theme
    const paper = getComputedStyle($('readerView')).getPropertyValue('--bg-reader').trim()
    if (!paper) return
    const custom = get('ink-' + theme)
    ink.value = custom || getComputedStyle($('readerView')).getPropertyValue('--text-primary').trim()
    const ratio = contrast(ink.value, paper, $('txtReader').dataset.art === 'plain' ? 0 : $('veil').value / 100)
    $('contrast').textContent = ratio < 4.5 ? '对比度偏低，已使用默认字色。请换个颜色或调淡壁纸。' : ''
    $('txtContent').style.setProperty('--text', ratio < 4.5 ? 'var(--ink)' : ink.value)
  }
  ink.oninput = () => { set('ink-' + $('readerView').dataset.theme, ink.value); updateInk() }
  $('resetInk').onclick = () => { records.removeItem('link-ink-' + $('readerView').dataset.theme); updateInk() }
  new MutationObserver(updateInk).observe($('readerView'), { attributes: true, attributeFilter: ['data-theme'] })
  new MutationObserver(updateInk).observe($('txtReader'), { attributes: true, attributeFilter: ['data-art'] })
  $('brightness').oninput=()=> {
    for(const id of ['txtReader','pdfReader','ebook']) $(id).style.opacity=$('brightness').value/100
    $('readerView').style.backgroundColor=$('brightness').value==='100'?'':'black'
  }
  $('systemLight').onclick=()=>{ $('brightness').value=100; $('brightness').dispatchEvent(new Event('input')) }
  $('night').onclick=()=>document.querySelector('#readingThemes [data-theme='+($('readerView').dataset.theme==='dusk'?'paper':'dusk')+']').click()
  ;[...$('faces').children].forEach((el,i)=>el.onclick=()=>{
    for(const button of $('faces').children) button.setAttribute('aria-pressed',String(button===el))
    $('face').selectedIndex=[0,0,2,1][i]
    $('face').oninput()
  })
  ;[...$('lines').children].forEach((el,i)=>el.onclick=()=>{
    for(const button of $('lines').children) button.setAttribute('aria-pressed',String(button===el))
    $('spacing').value=[16,20,24][i]
    $('spacing').dispatchEvent(new Event('input'))
  })
  function reflectPresets() {
    const face = $('face').selectedIndex
    for (const [i, button] of [...$('faces').children].entries()) {
      button.setAttribute('aria-pressed', String(i === [1,3,2][face]))
    }
    for (const [i, button] of [...$('lines').children].entries()) {
      button.setAttribute('aria-pressed', String(Number($('spacing').value) === [16,20,24][i]))
    }
  }
  $('face').addEventListener('change', reflectPresets)
  $('spacing').addEventListener('input', reflectPresets)
  reflectPresets()
  const turn = $('turn')
  const savedTurn = get('turn', 'auto')
  turn.value = savedTurn
  const hint = () => {
    $('turnHint').textContent = { auto:'开启横屏双页时左右翻页，单页时上下滚动', scroll:'上下滚动阅读', tap:'点左侧后退，点右侧前进，中间显示工具栏', curl:'轻点翻页，或左右拖动卷起书页', cover:'向左右滑动覆盖翻页', swipe:'向左滑前进，向右滑后退' }[turn.value]
  }
  turn.onchange = () => {
    set('turn', turn.value)
    hint()
    changeFlow()
  }
  hint()
  for (const area of [$('txtReader'), $('pdfReader'), $('ebook')]) {
    let origin, suppressClickUntil = 0
    const locked = () => $('readerView').classList.contains('paged')
    const cancel = () => { origin = null }
    turn.addEventListener('change', cancel)
    area.addEventListener('wheel', e => {
      if (locked() && !e.ctrlKey && !e.target.closest('#finish')) e.preventDefault()
    }, { passive:false })
    area.addEventListener('touchcancel', cancel)
    area.addEventListener('touchstart', e => {
      const point = e.touches[0]
      origin = turn.value !== 'curl' && locked() && area.id !== 'ebook' && e.touches.length === 1 &&
        point.clientX >= 8 && point.clientX <= innerWidth - 8 ? point : null
    }, { passive:true })
    area.addEventListener('touchend', e => {
      if (!locked() || !$('readerView').classList.contains('quiet') || !$('pick').hidden ||
        !origin || !window.getSelection().isCollapsed) return
      const dx = e.changedTouches[0].clientX - origin.clientX
      const dy = e.changedTouches[0].clientY - origin.clientY
      if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.5)) {
        suppressClickUntil = performance.now() + 400
        flip(dx < 0 ? 1 : -1)
      }
      origin = null
    })
    area.addEventListener('click', e => {
      if (e.defaultPrevented || e.target.closest('a,button,input')) return
      if (performance.now() < suppressClickUntil && e.sourceCapabilities?.firesTouchEvents) return
      const view = $('readerView')
      if(e.clientX<8 || e.clientX>innerWidth-8) return
      if(!$('pick').hidden){$('pick').hidden=true;return}
      const mode = turn.value === 'auto' ? (locked() ? 'tap' : 'scroll') : turn.value
      if(mode==='scroll' && view.classList.contains('quiet') && Math.abs(e.clientX/innerWidth-.5)>.2) return
      const action = tapAction({ selected: !getSelection().isCollapsed, hit:e.target.closest('mark'),
        overlay: !view.classList.contains('quiet') || !$('pick').hidden || !!document.querySelector('dialog[open]'),
        mode, x:e.clientX / innerWidth })
      if (action === 'selection') return
      if (action === 'previous' || action === 'next') return flip(action === 'next' ? 1 : -1)
      $('pick').hidden = true
      document.querySelector('dialog[open]')?.close()
      view.classList.toggle('quiet', action === 'close')
    })
  }
  return { begin, pause, clock }
}

// Bound contrast against the darkest or lightest possible wallpaper pixel.
export function contrast(ink, paper, opacity) {
  const channels = hex => hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255)
  const luminance = rgb => rgb.map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0)
  const fg = luminance(channels(ink))
  const bg = channels(paper)
  const min = luminance(bg.map(c => c * (1 - opacity)))
  const max = luminance(bg.map(c => c * (1 - opacity) + opacity))
  return Math.max(1, (min + .05) / (fg + .05), (fg + .05) / (max + .05))
}
