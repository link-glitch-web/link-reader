const $ = id => document.getElementById(id)
export const spreadQuery = '(orientation: landscape) and (min-width: 620px) and (min-height: 270px)'
export function defaultSpread(android, width, height, preference) {
  if (preference === 'off' || preference === 'on') return preference === 'on'
  return !android || Math.min(width, height) >= 600
}
export const spreadEnabled = () => $('turn').value !== 'scroll' && $('landscapeSpread').checked && matchMedia(spreadQuery).matches

// Explicit scrolling wins over the landscape preference. Auto retains the
// previous single-page scroll / landscape spread behaviour.
export const paged = () => $('turn').value === 'auto' ? spreadEnabled() : $('turn').value !== 'scroll'

export function setFlow(area, onScroll) {
  const locked = paged()
  $('readerView').classList.toggle('paged', locked)
  $('readerView').classList.toggle('book-spread', spreadEnabled())
  if (onScroll) area.removeEventListener('scroll', onScroll)
  if (locked) area.scrollTop = 0
  else {
    area.scrollLeft = 0
    if (onScroll) area.addEventListener('scroll', onScroll, { passive: true })
  }
}

function forText(element, visit) {
  const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let offset = 0
  for (let node; node = walk.nextNode();) {
    const result = visit(node, offset)
    if (result != null) return result
    offset += node.length
  }
}
function character(node, index, range) {
  range.setStart(node, index)
  range.setEnd(node, index + 1)
  return range.getBoundingClientRect()
}

// Android WebView exposes a rounded clientWidth but lays out columns at subpixel
// precision. A half-pixel difference becomes half a leaf after a few hundred turns.
export function spreadWidthOf(reader) {
  return reader.getBoundingClientRect().width || reader.clientWidth
}

export function spreadForOffset(reader, paragraphs, offset, columns = 1) {
  const rows = paragraphs.children
  let low = 0, high = rows.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (Number(rows[mid].dataset.start) <= offset) low = mid + 1
    else high = mid
  }
  const element = rows[Math.max(0, low - 1)]
  if (!element) return 0
  const textOffset = offset - Number(element.dataset.start)
  const index = Math.max(0, element.offsets?.forward[textOffset] ?? textOffset)
  const range = new Range()
  const rect = forText(element, (node, start) => index < start + node.length && node.length
    ? character(node, index - start, range) : null) || [...element.getClientRects()].at(-1)
  if (!rect) return 0
  return Math.max(0, Math.floor((rect.left - reader.getBoundingClientRect().left + reader.scrollLeft) * columns / spreadWidthOf(reader)))
}
export function offsetAtSpread(reader, paragraphs, page) {
  const width = spreadWidthOf(reader)
  const left = reader.getBoundingClientRect().left - reader.scrollLeft + width * page
  const right = left + width
  const range = new Range()
  const children = paragraphs.children
  let first = 0
  let end = children.length
  while (first < end) {
    const middle = (first + end) >> 1
    if (children[middle].getBoundingClientRect().right <= left) first = middle + 1
    else end = middle
  }
  for (let i = first; i < children.length; i++) {
    const element = children[i]
    const rect = element.getBoundingClientRect()
    if (rect.left >= right) break
    if (rect.right <= left) continue
    const index = forText(element, (node, start) => {
      if (!node.length || character(node, node.length - 1, range).right <= left) return
      let low = 0
      let high = node.length - 1
      while (low < high) {
        const middle = (low + high) >> 1
        if (character(node, middle, range).right <= left) low = middle + 1
        else high = middle
      }
      if (character(node, low, range).left < right) return start + low
    })
    if (index != null) return Number(element.dataset.start) + (element.offsets?.back[index] ?? index)
  }
  return null
}
