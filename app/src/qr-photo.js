import jsQR from 'jsqr'

// Camera photos are often several megapixels while the screen code occupies
// only a small part of them. Try the centre at native detail before the full
// frame, and keep each decoding pass small enough for Android WebView.
export function qrPhotoRegions(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new Error('照片尺寸无效')
  return [0.5, 0.75, 1].map(fraction => ({
    x: Math.round(width * (1 - fraction) / 2),
    y: Math.round(height * (1 - fraction) / 2),
    width: Math.round(width * fraction),
    height: Math.round(height * fraction)
  }))
}

export function decodeQrPixels(data, width, height) {
  return jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })?.data || null
}

export function scanQrBitmap(bitmap, createCanvas = () => document.createElement('canvas')) {
  const canvas = createCanvas()
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('无法读取照片')
  try {
    for (const region of qrPhotoRegions(bitmap.width, bitmap.height)) {
      const scale = Math.min(1, 1800 / Math.max(region.width, region.height))
      canvas.width = Math.max(1, Math.round(region.width * scale))
      canvas.height = Math.max(1, Math.round(region.height * scale))
      context.drawImage(bitmap, region.x, region.y, region.width, region.height, 0, 0, canvas.width, canvas.height)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
      const code = decodeQrPixels(pixels.data, pixels.width, pixels.height)
      if (code) return code
    }
    return null
  } finally {
    canvas.width = canvas.height = 0
  }
}
