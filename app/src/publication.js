import { spreadEnabled, paged, setFlow } from './text-spread.js'
import { repair } from './reanchor.js'
import { publicationNotes } from './study.js'
export function chapterLabel(label,index=0){
  const value=String(label||'').trim()
  if(/^(?:.*[\\/])?cover(?:[ _-]?page)?(?:\.x?html?)?(?:#.*)?$/i.test(value))return '封面'
  return !value||/\.x?html?(?:#.*)?$/i.test(value)?'第 '+(index+1)+' 节':value
}
import { publicationPages } from './publication-pages.js'
let view, pages
const $ = id => document.getElementById(id)
export function closePublication() {
  pages?.stop()
  view?.close()
  view?.remove()
  view = null
  $('ebook').hidden = $('ebookNav').hidden = true
}
export function stylePublication() {
  if (view?.renderer) {
    const spread = spreadEnabled()
    const columns = spread ? '2' : '1'
    const width = (spread ? Math.min(430,innerWidth*.45) : Number($('lineWidth').value))+'px'
    view.renderer.setAttribute('margin', (12+Number($('margin').value))+'px')
    if (view.renderer.getAttribute('max-inline-size') !== width) view.renderer.setAttribute('max-inline-size', width)
    if (view.renderer.getAttribute('max-column-count') !== columns) view.renderer.setAttribute('max-column-count', columns)
    setFlow($('ebook'))
    $('readingStatus').textContent = paged() ? '分页阅读' : '连续滚动'
    const flow = paged() ? 'paginated' : 'scrolled'
    if (view.renderer.getAttribute('flow') !== flow) view.renderer.setAttribute('flow', flow)
  }
  const css = getComputedStyle($('txtContent'))
  const paper = getComputedStyle($('readerView'))
  if (!view?.renderer) return
  const styles = 'body{color:' + paper.color + '!important;background:' + paper.backgroundColor +
    '!important;font-family:' + css.fontFamily + '!important;font-size:' + css.fontSize +
    '!important;line-height:' + css.lineHeight + '!important;letter-spacing:' + css.letterSpacing + '!important}p{text-indent:'+css.textIndent+'!important;text-align:'+css.textAlign+
    '!important;margin-bottom:'+$('paragraphGap').value+'px!important}'
  pages?.stop()
  pages = publicationPages(view,styles)
  view.renderer.setStyles?.(styles)
  for (const {doc} of view.renderer.getContents?.() || [])
    doc.documentElement.toggleAttribute('data-bound-page',$('turn').value==='curl')
  if (view.renderer.localName==='foliate-paginator') view.renderer.render()
}
export async function openPublication(book, file, save) {
  await import('foliate-js/view.js')
  view = document.createElement('foliate-view')
  $('ebook').hidden = $('ebookNav').hidden = false
  $('ebook').replaceChildren(view)
  view.addEventListener('external-link', e => e.preventDefault())
  view.addEventListener('load', ({detail:{doc}}) => {
    publicationInput(doc)
    doc.documentElement.toggleAttribute('data-bound-page',$('turn').value==='curl')
    doc.addEventListener('click', e => {
      if (!doc.getSelection().isCollapsed || e.target.closest('a,mark')) return
      const wasOpen=!$('pick').hidden
      queueMicrotask(()=>{
        if(wasOpen || $('pick').hidden) $('ebook').dispatchEvent(new MouseEvent('click',{clientX:e.clientX+(doc.defaultView.frameElement?.getBoundingClientRect().left || 0)}))
      })
    })
  })
  await publicationNotes(view,book)
  await view.open(file)
  stylePublication()
  view.addEventListener('relocate', ({ detail }) => {
    if (!view || !detail.cfi) return
    const renderer = view.renderer
    const index = detail.section?.current ?? renderer.getContents?.()[0]?.index ?? 0
    pages.update({index,location:detail.location})
    const single = !renderer.scrolled && view.book.sections.length === 1 && renderer.pages > 2
    // Foliate counts two sentinel pages only in paginated flow.
    const end = renderer.scrolled
      ? index === view.book.sections.length - 1 && renderer.end >= renderer.viewSize - 1
      : renderer.atEnd
    book.pageCount=single ? view.renderer.pages-2 : 10000
    const page = end ? book.pageCount : single ? Math.max(1,view.renderer.page) :
      Math.min(9999,Math.max(1, Math.round((detail.fraction || 0) * 10000)))
    book.progress = { page, cfi: detail.cfi,section:index,quoteContext:detail.range?.toString().slice(0,160)||'' }
    $('leaf').textContent = chapterLabel(detail.tocItem?.label,index)
    save(page)
  })
  $('prevLeaf').onclick = () => turnPublication(-1)
  $('nextLeaf').onclick = () => turnPublication(1)
  const section = $('toc').querySelector('section')
  section.replaceChildren()
  const entries=[]
  function add(items) {
    for(const item of items){
      entries.push(item)
      if(item.subitems)add(item.subitems)
    }
  }
  add(view.book.toc?.length ? view.book.toc : view.book.sections.map((_,i) => ({ label:'第 ' + (i+1) + ' 节', href:i })))
  section.classList.toggle('long-toc',entries.length>100)
  section.scrollTop=0
  section.onscroll=()=>{
    const first=entries.length>100?Math.max(0,Math.floor(section.scrollTop/48)-5):0
    const space=document.createElement('div')
    if(entries.length>100)space.style.cssText='height:'+entries.length*48+'px;padding-top:'+first*48+'px'
    for(const item of entries.slice(first,entries.length>100?first+40:entries.length)){
      const button=document.createElement('button')
      button.textContent=chapterLabel(item.label,entries.indexOf(item))
      button.onclick=()=>{$('toc').close();view.goTo(item.href)}
      space.append(button)
    }
    section.replaceChildren(space)
  }
  section.onscroll()
  const saved={...book.progress,total:book.pageCount||10000}
  if(saved.cfi && saved.quoteContext){
    const located=await repair(view,saved,{exact:saved.quoteContext}).catch(()=>null)
    if(located)saved.cfi=located.cfi
  }
  try {await view.init({lastLocation:saved.cfi})}
  catch {await view.goToFraction(saved.page/saved.total)}
  if (!saved.cfi && saved.page>1) await view.goToFraction(saved.page/saved.total)
}
export function typography(reflow, render) {
  const target = $('txtContent')
  const controls = ['face','paragraphGap','letterGap','indent','justify']
  function apply() {
    target.style.fontFamily = $('face').value
    target.style.setProperty('--paragraph', $('paragraphGap').value + 'px')
    target.style.letterSpacing = $('letterGap').value + 'px'
    target.style.textIndent = $('indent').checked ? '2em' : '0'
    target.style.textAlign = $('justify').checked ? 'justify' : 'start'
    reflow()
    stylePublication()
  }
  for (const id of controls) {
    const el = $(id)
    const prop = el.type === 'checkbox' ? 'checked' : 'value'
    const stored = localStorage.getItem('type-' + id)
    if (stored) el[prop] = JSON.parse(stored)
    el.oninput = () => { localStorage.setItem('type-' + id, JSON.stringify(el[prop])); apply() }
  }
  apply()
  $('fontFile').onchange = async e => {
    const file = e.target.files[0]
    if (!file || file.size > 52428800) return
    const font = await new FontFace('Imported', await file.arrayBuffer()).load()
    document.fonts.add(font)
    $('face').add(new Option(file.name, 'Imported'))
    $('face').value = 'Imported'
    apply()
  }
  $('invert').onclick = () => $('pdfReader').classList.toggle('inverted')
  $('convert').onchange = async e => {
    const to = e.target.value
    if (!to) return render(null)
    const { Converter } = await import('opencc-js')
    render(Converter({ from: to === 'tw' ? 'cn' : 'tw', to }))
  }
}

let animating = false
async function turnPublication(delta) {
  if (!view) return
  const current = view
  const advance = () => delta>0 ? current.next() : current.prev()
  if ($('turn').value !== 'curl' || matchMedia('(prefers-reduced-motion: reduce)').matches) return advance()
  if (animating) return
  animating = true
  const root = document.documentElement
  try {
    if (document.startViewTransition) {
      root.dataset.binding = delta>0 ? 'right' : 'left'
      root.style.setProperty('--hinge',spreadEnabled()?'50%':'0%')
      const transition = document.startViewTransition(advance)
      transition.ready.catch(()=>{})
      const timer = setTimeout(()=>transition.skipTransition(),700)
      try { await transition.finished } finally { clearTimeout(timer) }
    } else {
      const key = 'perspective(1300px) rotateY('+(-delta*34)+'deg)'
      await current.animate([{transform:'none'},{transform:key,filter:'brightness(.72)'}],160).finished
      await advance()
      await current.animate([{transform:key,filter:'brightness(.72)'},{transform:'none'}],160).finished
    }
  } finally {
    delete root.dataset.binding
    animating = false
  }
}

function publicationInput(doc) {
  const enabled = () => $('turn').value==='curl' && $('readerView').classList.contains('quiet') &&
    doc.getSelection().isCollapsed && $('pick').hidden && !document.querySelector('dialog[open]')
  const style = doc.createElement('style')
  style.textContent = 'html[data-bound-page]{touch-action:none!important;overscroll-behavior:none}'
  doc.head.append(style)
  let origin, suppress = 0
  for (const name of ['touchstart','touchmove','touchend']) doc.addEventListener(name,e=>{
    if ($('turn').value==='curl') e.stopImmediatePropagation()
  },{capture:true,passive:true})
  doc.addEventListener('pointerdown',e=>{
    origin = enabled() && e.isPrimary && !e.target.closest('a,mark') ? e : null
  })
  doc.addEventListener('pointercancel',()=>{origin=null})
  doc.addEventListener('pointerup',e=>{
    if (!origin || !enabled()) return
    const dx = origin.clientX-e.clientX
    if (Math.abs(dx)>Math.max(35,Math.abs(origin.clientY-e.clientY)*1.4)) {
      suppress = performance.now()+400
      turnPublication(Math.sign(dx))
    }
    origin = null
  })
  doc.addEventListener('click',e=>{
    if (performance.now()<suppress) e.stopImmediatePropagation()
  },true)
  doc.addEventListener('wheel',e=>{
    if (enabled() && !e.ctrlKey && e.deltaY) {
      e.preventDefault()
      turnPublication(Math.sign(e.deltaY))
    }
  },{passive:false})
  doc.addEventListener('keydown',e=>{
    if (enabled() && ['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault()
      turnPublication(e.key==='ArrowRight'?1:-1)
    }
  })
}
