import { splitParagraphs, clamp } from './reader-utils.js'

export const TEXT_WINDOW_CHARS = 100_000

export function textWindow(text, offset, size = TEXT_WINDOW_CHARS) {
  // A boundary between UTF-16 surrogates belongs to the following window.
  const boundary = n => n > 0 && n < text.length && /[\uDC00-\uDFFF]/.test(text.slice(n, n + 1)) ? n - 1 : n
  const base = Math.floor(clamp(offset, 0, Math.max(0, text.length - 1)) / size) * size
  const start = boundary(base + size) <= offset && base + size < text.length ? boundary(base + size) : boundary(base)
  const end = boundary(Math.min(base + (start > base ? 2 : 1) * size, text.length))
  const paragraphs = splitParagraphs(text.slice(start, end)).map(paragraph => ({
    ...paragraph, start: paragraph.start + start
  }))
  return { start, end, paragraphs }
}
