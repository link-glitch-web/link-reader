const $ = id => document.getElementById(id)
const clamp = n => Math.max(0,Math.min(1,n))
export const commits = (progress,speed) => progress + Math.max(-.25,Math.min(.32,speed*.32)) >= .32

// All x coordinates are measured in the forward direction. Reflect the
// construction for backward turns. A two-leaf sheet stops at the spine.
export function foldAt(p, spread, width) {
  const bend = Math.sin(Math.PI*p)
  const fold = width*(1-p/(spread?2:1))
  return { bend, fold, tip:fold*2-width }
}

function layer(parent,name) {
  const el = document.createElement('div')
  el.className = name
  parent.append(el)
  return el
}

export function textFace(area, page, rows) {
  const article = $('txtContent').cloneNode(!rows)
  const body = rows ? document.createElement('div') : article.querySelector('#txtParagraphs')
  if (rows) {
    for (const line of rows) {
      const p = document.createElement('p')
      p.textContent = line
      body.append(p)
    }
    article.append(body)
  }
  for (const el of article.querySelectorAll('[id]')) el.removeAttribute('id')
  article.removeAttribute('id')
  const css = getComputedStyle($('txtContent'))
  const cols = getComputedStyle($('txtParagraphs'))
  Object.assign(article.style,{maxWidth:'none',height:'100%',margin:'0',padding:css.padding})
  Object.assign(body.style,{height:'100%',columnCount:cols.columnCount,columnGap:cols.columnGap,columnFill:'auto'})
  return parent => {
    const viewport = layer(parent,'curl-text')
    viewport.append(article.cloneNode(true))
    const x = page < 0 ? Math.floor((viewport.scrollWidth-1)/area.clientWidth) : page
    viewport.scrollLeft = x*area.getBoundingClientRect().width
  }
}

export function pdfFace(sheet) {
  return parent => {
    const copy = sheet.cloneNode(true)
    for (const node of copy.querySelectorAll('.textLayer')) node.remove()
    const originals = sheet.querySelectorAll('canvas')
    copy.querySelectorAll('canvas').forEach((canvas,i)=>canvas.getContext('2d').drawImage(originals[i],0,0))
    layer(parent,'curl-pdf').append(copy)
  }
}

function paper(delta, area, front, next, spread) {
  const root = layer($('readerView'),'curl-sheet')
  root.inert = true
  root.setAttribute('aria-hidden','true')
  const width = area.clientWidth, height = area.clientHeight
  const css = getComputedStyle(area)
  function surface(parent,paint) {
    const el = layer(parent,'curl-face')
    el.style.background = css.background
    paint?.(el)
    return el
  }
  const under = surface(root,next)
  const shadow = layer(root,'curl-shadow')
  const back = layer(root,'curl-back')
  const reverse = surface(back,spread ? next : null)
  const bleed = surface(back,front)
  const light = layer(back,'curl-light')
  const right = delta > 0
  const sign = right ? 1 : -1
  const x = n => right ? n : width-n
  const edge = right ? 'left' : 'right'
  const direction = right ? 'to right' : 'to left'
  shadow.style.background = 'linear-gradient('+direction+',#100b084d,transparent)'
  light.style.background = 'linear-gradient('+direction+',#130c0838,transparent 9%,#fff1 43%,#fff3 71%,#2418082b 96%,#110a064d)'
  return {
    remove:()=>root.remove(),
    draw(p) {
      const {fold,tip,bend} = foldAt(p,spread,width)
      const skew = bend*Math.min(46,width*.05)
      const points = (a,b) => {
        const list = []
        for (let i=0;i<=12;i++) {
          const y=i/12
          list.push(x(a+skew*(.5-y+.32*Math.sin(Math.PI*y)))+'px '+height*y+'px')
        }
        for (let i=12;i>=0;i--) {
          const y=i/12
          list.push(x(b+skew*(.5-y+.12*Math.sin(Math.PI*y)))+'px '+height*y+'px')
        }
        return 'polygon('+list.join(',')+')'
      }
      under.style.clipPath = points(fold-1,width+skew)
      back.style.clipPath = points(tip,fold+1)
      const angle = -sign*skew/height
      reverse.style.transform = 'translate3d('+sign*tip+'px,0,0) skewX('+angle+'rad) scaleY('+(1+.025*bend)+')'
      bleed.style.transform = 'translate3d('+sign*tip+'px,0,0) scaleX(-1)'
      bleed.style.opacity = (spread ? .09 : .17)*bend
      light.style.transform = 'translate3d('+sign*tip+'px,0,0) skewX('+angle+'rad)'
      light.style[edge] = '0'
      light.style.width = fold-tip+'px'
      light.style.opacity = bend
      shadow.style[edge] = '0'
      shadow.style.transform = 'translate3d('+sign*(fold-2)+'px,0,0) skewX('+angle+'rad)'
      shadow.style.opacity = bend
    }
  }
}

export function installCurl(preview,turn) {
  let drag, scene, frame, blockedUntil=0
  const reader = $('readerView')
  const ready = () => $('turn').value==='curl' && !reader.hidden && reader.classList.contains('quiet') &&
    $('pick').hidden && getSelection().isCollapsed && !document.querySelector('dialog[open]')
  function cancel() {
    cancelAnimationFrame(frame)
    scene?.remove()
    scene = drag = null
  }
  function start(delta) {
    const faces = preview(delta)
    if (!faces) return false
    scene = paper(delta,...faces,reader.classList.contains('book-spread'))
    scene.draw(0)
    return true
  }
  function settle(delta,from,commit) {
    const start = performance.now()
    const duration = 140 + 190*Math.abs(Number(commit)-from)
    function tick(now) {
      const t = clamp((now-start)/duration)
      const ease = t*t*(3-2*t)
      scene.draw(from+(Number(commit)-from)*ease)
      if (t<1) frame = requestAnimationFrame(tick)
      else {
        cancel()
        if (commit) turn(delta)
      }
    }
    frame = requestAnimationFrame(tick)
  }
  function auto(delta) {
    if (scene || !ready()) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !start(delta)) return turn(delta)
    settle(delta,0,true)
  }
  reader.addEventListener('pointerdown',e=>{
    if (!e.isPrimary || e.button || scene || !ready() || !e.target.closest('#txtReader,#pdfReader') ||
        e.target.closest('a,button,mark,#finish')) return
    drag = {id:e.pointerId,x:e.clientX,y:e.clientY,last:e.clientX,time:e.timeStamp,speed:0}
  })
  reader.addEventListener('selectstart',e=>{
    if (scene || drag && performance.now()-drag.time<240) e.preventDefault()
  })
  window.addEventListener('pointermove',e=>{
    if (drag?.id!==e.pointerId) return
    const dx = drag.x-e.clientX
    if (!scene) {
      if (!ready() || Math.abs(drag.y-e.clientY)>Math.max(10,Math.abs(dx)) || e.timeStamp-drag.time>300) return cancel()
      if (Math.abs(dx)<8) return
      drag.delta = Math.sign(dx)
      if (!start(drag.delta)) return cancel()
    }
    drag.p = clamp(dx*drag.delta/innerWidth)
    drag.speed = (drag.last-e.clientX)*drag.delta/Math.max(8,e.timeStamp-drag.time)
    drag.last=e.clientX
    drag.time=e.timeStamp
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(()=>scene.draw(drag.p))
  })
  window.addEventListener('pointerup',e=>{
    if (drag?.id!==e.pointerId) return
    if (scene) {
      blockedUntil=performance.now()+400
      cancelAnimationFrame(frame)
      settle(drag.delta,drag.p,commits(drag.p,e.timeStamp-drag.time<100?drag.speed:0))
    }
    drag=null
  })
  reader.addEventListener('click',e=>{
    if (performance.now()<blockedUntil && e.target.closest('.reading-surface')) e.stopImmediatePropagation()
  },true)
  window.addEventListener('pointercancel',cancel)
  window.addEventListener('resize',cancel)
  window.addEventListener('blur',cancel)
  $('turn').addEventListener('change',cancel)
  reader.addEventListener('wheel',e=>{
    if (!ready() || e.ctrlKey || !e.target.closest('.reading-surface,#ebook')) return
    e.preventDefault()
    const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
    if (d) auto(Math.sign(d))
  },{passive:false})
  window.addEventListener('keydown',e=>{
    if (!ready() || !['ArrowRight','ArrowLeft'].includes(e.key) || e.target.matches('input,textarea,select')) return
    e.preventDefault()
    e.stopPropagation()
    auto(e.key==='ArrowRight'?1:-1)
  },true)
  return {auto,cancel}
}
