export function tapAction({ selected, hit, overlay, mode, x }) {
  if (selected || hit) return 'selection'
  if (overlay) return 'close'
  if (mode === 'scroll' || x >= .3 && x <= .7) return 'tools'
  return x < .3 ? 'previous' : 'next'
}

export function visibleRatio({ scrollTop, clientHeight, scrollHeight }, paged, step = clientHeight) {
  const bottom = Math.max(0, scrollTop) + clientHeight
  if (scrollHeight <= clientHeight + 8 || bottom >= scrollHeight - 24) return 1
  if (!paged) return bottom / scrollHeight
  const total = 1 + Math.ceil((scrollHeight - clientHeight) / Math.max(1,step))
  return Math.min(total - 1, 1 + Math.floor(scrollTop / Math.max(1,step))) / total
}

export const displayPercent = ratio => ratio >= 1 ? 100 : Math.min(99.9, Math.round(ratio * 1000) / 10)
