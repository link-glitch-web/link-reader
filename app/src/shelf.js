export const excerpts = []

export function shelfOrder(books, query, order) {
  const key = query.trim().toLowerCase()
  return books.filter(book => (book.display || book.name).toLowerCase().includes(key)).sort((a, b) => {
    if (order === 'name') return (a.display || a.name).localeCompare(b.display || b.name, 'zh-CN', { numeric: true })
    if (order === 'recent' && a.lastOpenedAt !== b.lastOpenedAt) return (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0)
    return b.createdAt - a.createdAt
  })
}

export const coverDesigns = ['宣纸题签','松烟书腰','暮粉花笺','藏蓝烫金','青岚远山','焦糖布面','雾蓝潮汐','杏色落日','曜石星轨']

export function* shuffledCovers(random = Math.random) {
  let previous
  while (true) {
    const bag = coverDesigns.map((_, i) => i)
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[bag[i], bag[j]] = [bag[j], bag[i]]
    }
    if (bag[0] === previous) [bag[0], bag[1]] = [bag[1], bag[0]]
    yield* bag
    previous = bag.at(-1)
  }
}

export function coverIndex(name) {
  const hash = [...name].reduce((n, char) => Math.imul(n, 31) + char.codePointAt(0) | 0, 0)
  return (hash >>> 0) % coverDesigns.length
}

export function cover(book, name) {
  const node = document.createElement('span')
  node.className = 'book-cover ' + book.type
  node.setAttribute('aria-hidden', 'true')
  const saved = book.id && localStorage.getItem('coverStyle:' + book.id)
  const style = book.coverStyle ?? (/^[0-8]$/.test(saved ?? '') ? Number(saved) : book.sampleBinding ?? coverIndex(name))
  node.dataset.style = Number.isInteger(style) && style >= 0 && style < coverDesigns.length ? style : coverIndex(name)
  node.innerHTML = '<svg class="binding" viewBox="0 0 160 240" aria-hidden="true"><use href="#binding-' + node.dataset.style + '"/></svg>'
  const label = document.createElement('span')
  label.textContent = name
  label.className = 'book-lettering'
  const length = [...name].length
  node.style.setProperty('--type-size', (length <= 4 ? 16 : length <= 10 ? 13 : length <= 14 ? 10.5 : 9) + 'cqi')
  node.append(label)
  if (book.author) {
    const author = document.createElement('small')
    author.textContent = book.author
    node.append(author)
  }
  return node
}
