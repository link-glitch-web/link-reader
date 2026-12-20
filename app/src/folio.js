// One layout at a time. Freeze the capacity estimate, then replace individual
// windows with measured counts. Entering a new window cannot move its start.
export class WindowPages {
  constructor(length, size, capacity, chapters = []) {
    this.size = size
    this.counts = Array.from({length: Math.ceil(length / size)}, () => 0)
    for (const {at} of chapters) {
      const index = Math.floor(at / size)
      if (index < this.counts.length) this.counts[index]++
    }
    const headings = this.counts
    const average = chapters.length / headings.length
    this.counts = headings.map((n,i) => Math.max(1, Math.ceil(
      Math.min(size, length - i * size) / capacity + (n - average) * .06)))
    this.total = this.counts.reduce((a,b) => a+b,0)
  }
  measure(start, count) {
    const index = Math.round(start / this.size)
    this.total += count - this.counts[index]
    this.counts[index] = count
    let first = 1
    for (let i = 0; i < index; i++) first += this.counts[i]
    return first
  }
}

export function folio(first, total, columns = 1, count = columns) {
  const label = n => n <= total ? n + ' / ' + total : ''
  document.getElementById('leftNumber').textContent = columns === 2 ? label(first) : ''
  document.getElementById('rightNumber').textContent = count === columns ? label(first + columns - 1) : ''
}
