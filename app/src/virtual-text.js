import { clamp } from './reader-utils.js'

export class VirtualText {
  constructor(paragraphs, width, fontSize, spacing = 2) {
    this.spacing = spacing
    this.paragraphs = paragraphs
    this.heights = paragraphs.map(p => this.estimate(p, width, fontSize))
    this.prefix = [0]
    this.rebuild()
  }
  estimate(paragraph, width, fontSize) {
    const charsPerLine = Math.max(10, Math.floor(width / fontSize))
    const lines = paragraph.text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0)
    return Math.max(1, lines) * fontSize * this.spacing + fontSize * 1.5
  }
  rebuild() {
    this.prefix = [0]
    for (const height of this.heights) this.prefix.push(this.prefix.at(-1) + height)
  }
  indexAt(position) {
    let lo = 0, hi = this.paragraphs.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.prefix[mid + 1] <= position) lo = mid + 1
      else hi = mid
    }
    return clamp(lo, 0, Math.max(0, this.paragraphs.length - 1))
  }
  indexForOffset(offset) {
    let lo = 0, hi = this.paragraphs.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.paragraphs[mid].start <= offset) lo = mid + 1
      else hi = mid
    }
    return clamp(lo - 1, 0, Math.max(0, this.paragraphs.length - 1))
  }
  positionForOffset(offset) {
    if (!this.paragraphs.length) return 0
    const i = this.indexForOffset(offset)
    const p = this.paragraphs[i]
    return this.prefix[i] + clamp((offset - p.start) / Math.max(1, p.length), 0, 1) * this.heights[i]
  }
  offsetAt(position) {
    if (!this.paragraphs.length) return 0
    const i = this.indexAt(position)
    const p = this.paragraphs[i]
    return Math.round(p.start + clamp((position - this.prefix[i]) / this.heights[i], 0, 1) * p.length)
  }
  range(scrollTop, viewportHeight) {
    return { start: Math.max(0, this.indexAt(scrollTop) - 20), end: Math.min(this.paragraphs.length, this.indexAt(scrollTop + viewportHeight) + 21) }
  }
}
