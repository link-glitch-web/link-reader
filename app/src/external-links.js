import { Capacitor, registerPlugin } from '@capacitor/core'
import { isHttpUrl } from './external-url.js'

export function openExternal(url, onError) {
  if (!isHttpUrl(url)) {
    onError?.(new Error('无效链接'))
    return false
  }
  if (Capacitor.getPlatform() === 'android') {
    registerPlugin('PrivateFiles').openExternal({ url }).catch(error => onError?.(error))
    return true
  }
  window.open(url, '_blank', 'noopener,noreferrer')
  return true
}

// Android WebView 对 target=_blank 的外链处理不一致；统一交给系统浏览器，
// 这样应用内的外部入口才能可靠打开，也不会把外部网页塞进阅读 WebView。
export function wireExternalLinks(onError) {
  if (Capacitor.getPlatform() !== 'android') return
  document.addEventListener('click', event => {
    const link = event.target?.closest?.('a[href]')
    if (!link || link.target !== '_blank' || !isHttpUrl(link.href)) return
    event.preventDefault()
    openExternal(link.href, onError)
  }, true)
}
