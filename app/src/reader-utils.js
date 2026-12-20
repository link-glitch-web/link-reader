import limits from '../../shared/book-limits.json' with { type: 'json' }

export const MAX_BOOK_BYTES = limits.maxBookBytes

export function importSizeError(size) {
  return !size || size > MAX_BOOK_BYTES ? '文件为空或超过 50 MB' : null
}

export function decodeText(buffer, encoding = 'auto') {
  if (encoding !== 'auto') return new TextDecoder(encoding).decode(buffer)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('gb18030').decode(buffer)
  }
}

export function splitParagraphs(text) {
  const normalized = text.replace(/\r\n?/g, '\n')
  const paragraphs = []
  const pattern = /[^\n]+(?:\n(?!\n)[^\n]+)*/g
  for (const match of normalized.matchAll(pattern)) {
    for (let start = 0; start < match[0].length;) {
      let end = Math.min(start + 2000, match[0].length)
      if (end < match[0].length && /[\uDC00-\uDFFF]/.test(match[0][end])) end--
      const raw = match[0].slice(start, end)
      const value = raw.trim()
      if (value) paragraphs.push({ text: value, start: match.index + start, length: raw.length })
      start = end
    }
  }
  return paragraphs
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

export function readingPercent(position, total) {
  return total > 0 ? Math.round(clamp(position / total, 0, 1) * 100) : 0
}

export function resolveVisibleIndex(foundIndex, paragraphCount) {
  return foundIndex < 0 ? Math.max(0, paragraphCount - 1) : foundIndex
}

export function formatSize(bytes) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
