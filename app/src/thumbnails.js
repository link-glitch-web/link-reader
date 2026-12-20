import { browserRecords } from './private-records.js'

// Serialize EPUB cover decoding so a shelf does not launch many decoders together.
let pending = Promise.resolve()
const cache = new Map()

async function embeddedCover(book, load, key) {
  const db = await browserRecords()
  try {
    const cached = (await db.read({ key })).value
    if (cached) return cached
    const { makeBook } = await import('foliate-js/view.js')
    const epub = await makeBook(await load(book))
    try {
      const blob = await epub.getCover()
      if (!blob) return null
      const image = await createImageBitmap(blob, { resizeWidth: 240 })
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 240
        canvas.height = Math.min(600, image.height)
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
        const data = canvas.toDataURL('image/webp', .78)
        await db.write({ key, value: data })
        return data
      } finally { image.close() }
    } finally { epub.destroy?.() }
  } finally { db.close() }
}

export function thumbnail(node, book, load) {
  if (book.type !== 'epub') return node
  const key = 'cover:' + (book.contentHash || book.id)
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return
    observer.disconnect()
    pending = pending.then(async () => {
      if (!node.isConnected || node.querySelector('.custom-cover')) return
      if (!cache.has(key)) cache.set(key, await embeddedCover(book, load, key))
      const data = cache.get(key)
      if (data && node.isConnected) {
        const image = new Image()
        image.alt = ''
        image.src = data
        node.append(image)
      }
    }).catch(() => cache.set(key, null))
  })
  observer.observe(node)
  return node
}
