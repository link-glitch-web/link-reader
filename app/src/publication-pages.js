import { folio } from './folio.js'

function metrics(renderer) {
  if (renderer.scrolled) {
    const count = Math.max(1, Math.ceil(renderer.viewSize / renderer.size))
    return { columns:1, count, offset:Math.round((count-1)*renderer.start / Math.max(1,renderer.viewSize-renderer.size)) }
  }
  const columns = renderer.columnCount || 1
  const offset = Math.max(0,renderer.page-1)*columns
  let count = Math.max(1,renderer.pages-2)*columns
  if (columns === 2) {
    const doc = renderer.getContents()[0]?.doc
    if (doc?.body && !renderer.vertical) {
      const range = doc.createRange()
      range.selectNodeContents(doc.body)
      const rect = range.getBoundingClientRect()
      const root = doc.documentElement.getBoundingClientRect()
      const extent = renderer.getAttribute('dir') === 'rtl' ? root.right-rect.left : rect.right-root.left
      if (extent > 0 && extent <= (count-1)*renderer.size/2) count--
    }
  }
  return { count, columns, offset }
}

// Reuse a single offscreen Foliate paginator, never a second whole book DOM.
export function publicationPages(view, css) {
  const {renderer,book} = view
  const fractions = view.getSectionFractions()
  let counts, stopped = false, current
  function display() {
    if (stopped || !current) return
    const {index,columns,count,offset} = current
    const first = counts.slice(0,index).reduce((a,b)=>a+b,1)
    folio(first+offset, counts.reduce((a,b)=>a+b,0), columns, Math.min(columns,count-offset))
  }
  async function calibrate() {
    const probe = renderer.cloneNode(false)
    probe.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;width:'+
      renderer.clientWidth+'px;height:'+renderer.clientHeight+'px'
    probe.inert = true
    probe.open(book)
    probe.setStyles(css)
    document.body.append(probe)
    try {
      for (let index=0;index<counts.length;index++) {
        if (stopped) break
        if (!counts[index] || index === current.index) continue
        await new Promise(resolve => requestIdleCallback(resolve,{timeout:500}))
        if (stopped) break
        await probe.goTo({index,anchor:0})
        const item = probe.getContents()[0]
        if (item?.index !== index) continue
        await item.doc.fonts.ready
        if (stopped) break
        if (probe.size) counts[index] = metrics(probe).count
        display()
      }
    } finally {
      probe.remove()
      if (probe.getContents().length) probe.destroy()
    }
  }
  return {
    stop() { stopped = true },
    update({index,location}) {
      if (renderer.localName !== 'foliate-paginator' || !renderer.size) {
        folio(index+1,book.sections.length)
        return
      }
      current = {index,...metrics(renderer)}
      if (!counts) {
        const unit = Math.max(1,location?.total || 1)
        const weight = i => Math.max(1,(fractions[i+1]-fractions[i])*unit || 1)
        counts = book.sections.map((s,i)=>s.linear === 'no' ? 0 :
          Math.max(1,Math.round(current.count*weight(i)/weight(index))))
        if (counts.length>1) calibrate().catch(error=>console.warn('EPUB 分页校准',error))
      }
      counts[index] = current.count
      display()
    }
  }
}
