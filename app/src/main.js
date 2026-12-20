import {dressText} from './dress.js'
import { backHandler } from './back.js'
import { showCustomCover } from './custom-cover.js'
import { installCurl, textFace, pdfFace } from './curl.js'
import { folio, WindowPages } from './folio.js'
import { paged, setFlow, spreadEnabled, spreadForOffset, offsetAtSpread, spreadWidthOf, defaultSpread } from './text-spread.js'
import { importDocuments, validateDocument } from './local-import.js'
import { records, flushRecords, snapshotBeforeV5, initRecords, bindBooks, browserRecords } from './private-records.js'
import { focus,offsets } from './precision.js'
import { visibleRatio, displayPercent } from './viewport.js'
import { duration } from './reading-time.js'
import { options, navigation, exchange, refreshMark, contents } from './navigation.js'
import { backup } from './backup.js'
import { settings } from './settings.js'
import { thumbnail } from './thumbnails.js'
import { excerpts, shelfOrder, cover as fallback } from './shelf.js'
import { createSaveQueue } from './save-queue.js'
import * as pdfjs from 'pdfjs-dist/build/pdf.mjs'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?url'
import { decodeText, clamp, readingPercent, formatSize, importSizeError } from './reader-utils.js'
import { VirtualText } from './virtual-text.js'
import { hashBlob,rangeFile } from './range-file.js'
import { indexedText } from './indexed-text.js'
import { textWindow, TEXT_WINDOW_CHARS } from './text-window.js'
import { getBooks, getBook, saveBook, removeBook, recycle } from './storage.js'
import { createAndroidStore } from './android-storage.js'
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core'
import { App } from '@capacitor/app'
import { syncFromPhone } from './sync-ui.js'
import { pairingCode, parsePairingCode } from './pairing.js'
import QRCode from 'qrcode'
import { scanQrBitmap } from './qr-photo.js'
import './style.css'
import './styles/tokens.css'
import './styles/shelf.css'
import './styles/reader50.css'
import './styles/edition.css'
import './styles/dress.css'
import { installArt, updateTrack } from './artwork.js'
import { discover } from './discover.js'
import { wireExternalLinks } from './external-links.js'
import { study, paint, stopVoice } from './study.js'
import { openPublication, closePublication, typography, stylePublication } from './publication.js'
import { chapterIndex } from './chapters.js'
import { editText, groups, shell, bookMenu, filterShelf } from './shell.js'

installArt()
pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker
const desktop = window.readerDesktop
const android = !desktop && Capacitor.getPlatform() === 'android' ? createAndroidStore() : null
const localNetwork = android ? registerPlugin('LocalNetwork') : null
const pairingQr = android ? registerPlugin('PairingQr') : null
const $ = id => document.getElementById(id)
const ui = Object.fromEntries(['shelfView','readerView','bookList','bookCount','emptyView','storageHint','importButton','emptyImportButton','fileInput','syncToggle','syncPanel','syncClose','desktopPair','mobilePair','pairAddresses','pairSecret','pairQr','scanPair','choosePair','pairImage','pairGallery','syncAddress','syncSecret','syncNow','syncStatus','backButton','bookTitle','formatBadge','readingStatus','txtControls','pdfControls','encodingSelect','fontDecrease','fontIncrease','fontValue','zoomOut','zoomIn','zoomValue','openStatus','txtReader','txtContent','txtTopSpacer','txtParagraphs','txtBottomSpacer','pdfReader','pdfPages','pdfLoading','progressFill','progressLabel','pdfPageControls','prevPage','nextPage','pageLabel','saveLabel','dropOverlay','toast'].map(id => [id, $(id)]))

let activeBook = null
let readerOwnsFullscreen = false
let activeText = ''
let paragraphs = []
let virtual = null
let textPaged = false
let spreadPage = 0
let pageMap, layoutKey, leaves, firstLeaf
function measureWindow(count, capacity, columns) {
  const content = ui.txtContent
  const key = [activeBook.id, columns, ui.txtReader.clientWidth, ui.txtReader.clientHeight,
    content.style.cssText, !!convert, activeText.length].join('|')
  if (key !== layoutKey) {
    pageMap = new WindowPages(activeText.length || 1, columns ? TEXT_WINDOW_CHARS / 5 : TEXT_WINDOW_CHARS,
      Math.max(1,capacity), contents(activeBook,activeText))
    layoutKey = key
  }
  firstLeaf = pageMap.measure(textSection.start, count)
}
let spreadCount = 1
let renderedSpread
let spreadWidth = 0
let spreadHeight = 0
let textSection = { start: 0, end: 0 }
let lastTextScrollTop = 0
let textSwitchAt = 0
let visibleRange = { start: -1, end: -1 }
let pdfDocument = null
let pdfZoom = 1
let pdfPages = []
let pdfObserver = null
let pdfGeneration = 0
let saveTimer = null
const saves = createSaveQueue(persist, error => {
  ui.saveLabel.textContent = activeBook?.sample ? '本次试读' : error ? '未保存 · 请重试' : '已保存到本机'
  $('retrySave').hidden = !error
  if (error) toast('阅读位置保存失败：' + error.message)
})
let toastTimer = null
let opening = 0
let restoring = false

function toast(message) {
  ui.toast.textContent = message
  ui.toast.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ui.toast.classList.remove('show'), message.includes('书签') ? 1400 : 2200)
}
async function toggleSyncPanel() {
  ui.syncPanel.hidden = !ui.syncPanel.hidden
  ui.syncToggle.setAttribute('aria-expanded', String(!ui.syncPanel.hidden))
  if (ui.syncPanel.hidden) {
    ui.pairSecret.value = ui.syncSecret.value = ''
    ui.pairQr.removeAttribute('src')
    return desktop?.stopSync()
  }
  ui.syncPanel.parentElement.scrollTop = 0
  ui.desktopPair.hidden = !desktop
  ui.mobilePair.hidden = !android
  if (desktop) {
    await desktop.startSync()
    const info = await desktop.syncInfo()
    if (ui.syncPanel.hidden) return
    ui.pairAddresses.textContent = info.error ? `同步服务启动失败：${info.error}` : `电脑地址：${info.addresses.map(item => `${item.name} ${item.address}`).join('；')}，端口 ${info.port}`
    $('pin').textContent = info.pin ? 'PIN ' + info.pin : ''
    ui.pairSecret.value = info.secret || ''
    const preferred = info.addresses.find(item => /WLAN|Wi-Fi|无线/i.test(item.name)) || info.addresses.find(item => /^(10\.|172\.|192\.168\.)/.test(item.address))
    if (preferred && info.secret) {
      ui.pairQr.src = await QRCode.toDataURL(pairingCode(preferred.address, info.secret), { width: 360, margin: 4 })
      ui.pairQr.hidden = false
    }
  } else if (android) {
    ui.syncAddress.value = records.getItem('link-sync-address') || ''
    ui.syncSecret.value = (await registerPlugin('PrivateFiles').read({ key: 'pair' })).value || ''
  }
}
async function scanPairing(file) {
  try {
    if (!file) return
    ui.syncStatus.textContent = '正在识别二维码…'
    let decoded
    if (android) {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(new Error('无法读取照片，请重新拍照'))
        reader.readAsDataURL(file)
      })
      decoded = (await pairingQr.scan({ image: dataUrl.slice(dataUrl.indexOf(',') + 1) })).value
    } else {
      const bitmap = await createImageBitmap(file)
      try { decoded = scanQrBitmap(bitmap) } finally { bitmap.close() }
    }
    if (!decoded) throw new Error('没有识别到二维码，请让整个方码处于照片中央并重新拍照')
    const pairing = parsePairingCode(decoded)
    ui.syncAddress.value = pairing.address
    ui.syncSecret.value = pairing.secret
    ui.syncStatus.textContent = '配对码已填入，请输入电脑上的 6 位 PIN，再点击“立即同步”开始传输。'
  } catch (error) { ui.syncStatus.textContent = `扫码失败：${error.message}` }
}
async function syncBooks() {
  if (ui.syncNow.disabled || activeBook) return
  ui.syncNow.disabled = true
  ui.bookList.inert = true
  ui.importButton.disabled = ui.emptyImportButton.disabled = true
  try {
    await syncFromPhone(ui, android, () => localNetwork.requestAccess(), options => CapacitorHttp.post(options), preferences.clock)
  } catch (error) {
    ui.syncStatus.textContent = '同步失败：' + error.message
  } finally {
    ui.syncNow.disabled = false
    ui.bookList.inert = false
    ui.importButton.disabled = ui.emptyImportButton.disabled = false
    await refreshShelf().catch(error => toast(error.message))
  }
}
function title(book) { return records.getItem('alias:' + book.id) || book.name.replace(/\.(txt|pdf|epub|mobi|azw3|fb2|cbz)$/i, '') }
function percent(book) { return book.progress?.visible ?? (book.type !== 'txt' ? readingPercent(book.progress?.page || 1, book.pageCount || 0) : readingPercent(book.progress?.offset || 0, book.textLength || 0)) }
function showShelf() { desktop?.releaseBook(); ui.shelfView.hidden = false; ui.readerView.hidden = true }
function showReader() { ui.shelfView.hidden = true; ui.readerView.hidden = false }

async function listBooks() { return desktop ? desktop.listBooks() : android ? android.listBooks() : getBooks() }
async function fetchBook(id) {
  if (id.startsWith('sample-')) return structuredClone(excerpts.find(item => item.id === id))
  return desktop ? desktop.getBook(id) : android ? android.getBook(id) : getBook(id)
}
async function readBytes(book) {
  if (book.sample) return new TextEncoder().encode(book.text)
  return desktop ? new Uint8Array(await desktop.readBook(book.id)) : android ? android.readBook(book) : new Uint8Array(await book.blob.arrayBuffer())
}
async function persist(book) {
  if (book.sample) { Object.assign(excerpts.find(item => item.id === book.id), book); return }
  if (book.size > 52428800) return
  if (desktop) return desktop.updateBook(book.id, book.type === 'txt'
    ? { progress: { ...book.progress }, encoding: book.encoding, textLength: book.textLength, lastOpenedAt: book.lastOpenedAt }
    : { progress: { ...book.progress }, pageCount: book.pageCount, lastOpenedAt: book.lastOpenedAt })
  if (android) return android.updateBook(book)
  return saveBook(book)
}
let preview, convert
function saveCurrent() {
  if (preview) return
  if (activeBook) return saves.save(activeBook)
}
function queueSave() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { saveTimer = null; saveCurrent() }, 350) }
async function flushSave() {
  do {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saveCurrent() }
    if (!await saves.flush()) return false
  } while (saveTimer)
  return true
}
let dismissed = false
function updateTextProgress() {
  if (textPaged) {
    const columns = spreadEnabled() ? 2 : 1
    if (pageMap) folio(firstLeaf + spreadPage * columns, pageMap.total, columns,
      Math.min(columns, leaves - spreadPage * columns))
    const end = offsetAtSpread(ui.txtReader, ui.txtParagraphs, spreadPage + 1) ?? textSection.end
    updateProgress(end, activeText.length || 1)
    return
  }
  const {scrollTop,clientHeight}=ui.txtReader
  const scrollHeight=Math.max(clientHeight,ui.txtContent.offsetHeight)
  const count = Math.ceil(scrollHeight / Math.max(1, clientHeight))
  measureWindow(count, (textSection.end - textSection.start) * clientHeight / scrollHeight, 0)
  folio(firstLeaf + Math.round((count - 1) * scrollTop / Math.max(1, scrollHeight-clientHeight)), pageMap.total)
  const ratio = visibleRatio({scrollTop,clientHeight,scrollHeight}, false)
  updateProgress(textSection.start + (textSection.end - textSection.start) * ratio, activeText.length || 1)
}
function updateProgress(value, total) {
  const n = displayPercent(value / total)
  activeBook.progress.visible = n
  if($('seekHint').hidden) { $('seek').value=n*10; updateTrack($('seek')) }
  refreshMark(activeBook)
  ui.progressFill.style.width = n + '%'
  ui.progressLabel.textContent = '阅读进度 ' + n + '%'
  const toc = contents(activeBook, activeText)
  const current = chapterIndex(toc, activeBook.progress.offset)
  const chapter = toc[current]
  $('chapterHeader').textContent = activeBook.type === 'txt' ? chapter?.label || title(activeBook) :
    activeBook.type === 'pdf' ? title(activeBook) : $('leaf').textContent
  $('edgeTotalProgress').textContent = n + '%'
  const next = toc[current + 1]?.at ?? activeText.length
  const relative = chapter && next > chapter.at ? Math.floor(100 * clamp((value - chapter.at) / (next - chapter.at), 0, 1)) : null
  $('edgeChapterProgress').textContent = relative == null ? '' : '本章 ' + relative + '%'
  if(!$('sideNotes').hidden) $('sideNotes').dispatchEvent(new Event('refresh'))
  if (n < 100) dismissed = false
  $('finish').hidden = dismissed || n < 100
  if (!$('finish').hidden) {
    const notes = JSON.parse(records.getItem('notes:'+activeBook.id) || '[]').filter(n => !n.deleted)
    $('endStats').textContent = duration(preferences.clock.stats.books[activeBook.id]?.total) + ' · ' + notes.length + ' 处划线 · ' + notes.filter(n => n.note).length + ' 条想法'
  }
}

let shelfBooks = []
async function refreshShelf() {
  shelfBooks = shelfOrder(await listBooks(), '', 'recent')
  await bindBooks(shelfBooks)
  const latest = shelfBooks[0]
  $('resume').querySelector('.book-cover')?.remove()
  if (latest) $('resume').prepend(cover(latest, title(latest)))
  ui.emptyView.hidden = Boolean(latest)
  $('resume').hidden = !latest
  $('filters').hidden = !latest
  $('sampleHint').hidden = Boolean(latest)
  $('shelfTitle').textContent = '我的书架'
  ui.bookCount.hidden = !latest
  ui.bookCount.textContent = shelfBooks.length
  if (latest) {
    $('resumeLabel').textContent = latest.lastOpenedAt ? '上次读到' : '新书入架'
    $('resumeMeter').value = percent(latest)
    $('resumeMeter').parentElement.style.setProperty('--at', $('resumeMeter').value+'%')
    $('resumeName').textContent = title(latest)
    $('resumeName').title = title(latest)
    $('resumeMeta').textContent = latest.type.toUpperCase() + '　·　' +
      (latest.lastOpenedAt ? '已读 ' + percent(latest) + '%' : formatSize(latest.size))
    $('resumeButton').textContent = (latest.lastOpenedAt ? '继续阅读' : '开始阅读') + '　→'
    $('resumeButton').onclick = () => openBook(latest.id)
  }
  drawBooks()
}

function cover(book,name) {
  const node = fallback(book, name)
  showCustomCover(node, book.id).catch(() => {})
  if (book.preferBinding) return node
  return thumbnail(node, book, async b => {
    const item = desktop ? b : await fetchBook(b.id)
    return item.blob || (b.size > 5 * 1048576 ? rangeFile(b, async (offset, limit) => desktop
      ? new Uint8Array(await desktop.readChunk(b.id, offset, limit))
      : android.stream.read(item, offset, limit)) : new File([await readBytes(item)], b.name))
  })
}
const selectedBooks=new Set()
function selectBook(book) {
  if(selectedBooks.has(book.id)) selectedBooks.delete(book.id)
  else selectedBooks.add(book.id)
  drawBooks()
}
async function chooseBinding(book, coverStyle) {
  if (book.sample) records.setItem('coverStyle:' + book.id, String(coverStyle))
  else if (desktop) await desktop.updateBook(book.id, { coverStyle })
  else {
    const item = await fetchBook(book.id)
    Object.assign(item, { coverStyle, preferBinding: true })
    if (android) await android.updateBook(item)
    else await saveBook(item)
  }
}
function drawBooks() {
  $('batch').hidden=!selectedBooks.size
  $('selectedCount').textContent=selectedBooks.size+' 本'
  const all = [...shelfBooks, ...excerpts.filter(b => !records.getItem('hide-' + b.id))]
  const visible = filterShelf(shelfOrder(all.map(book => ({ ...book, display: title(book) })), $('search').value, $('order').value))
  $('noMatch').hidden = visible.length !== 0
  ui.bookList.replaceChildren()
  for (const book of visible) {
    const card = document.createElement('div')
    card.className = 'book-card'
    const button = document.createElement('button')
    button.className = 'book-main'
    button.type = 'button'
    button.addEventListener('click', () => selectedBooks.size ? !book.sample && selectBook(book) : openBook(book.id))
    button.setAttribute('aria-pressed', String(selectedBooks.has(book.id)))
    card.classList.toggle('completed',!!records.getItem('shelf-done'+book.id) || book.progress.visible===100)
    const details = document.createElement('span')
    details.className = 'book-details'
    const name = document.createElement('strong')
    name.textContent = name.title = title(book)
    const meta = document.createElement('small')
    meta.textContent = book.sample ? book.genre + '  ·  ' + book.text.length + ' 字'
      : book.type.toUpperCase() + '  ·  ' + formatSize(book.size)
    if (book.size > 52428800) meta.textContent += ' · 仅本机'
    details.append(name, meta)
    const progress = document.createElement('span')
    progress.className = 'book-state'
    progress.textContent = book.sample ? '试读　→' : book.lastOpenedAt ? '已读 ' + percent(book) + '%' : '未读'
    if (!book.sample) {
      const meter = document.createElement('progress')
      meter.max = 100
      meter.value = percent(book)
      meter.setAttribute('aria-label', '阅读进度')
      const track=document.createElement('span')
      track.className='meterTrack'
      track.style.setProperty('--at',meter.value+'%')
      track.append(meter)
      details.append(track)
    }
    details.append(progress)
    button.append(cover(book, title(book)), details)
    card.append(button)
    if (!book.sample) {
      const remove = document.createElement('button')
      remove.className = 'delete-book'
      remove.title = '从书架删除'
      remove.setAttribute('aria-label', '删除' + title(book))
      remove.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7"/></svg>'
      remove.addEventListener('click', () => deleteBook(book))
      const rename = document.createElement('button')
      rename.className = 'rename'
      rename.textContent = '改名'
      rename.onclick = () => {
        $('alias').value = title(book)
        $('renameForm').onsubmit = event => {
          event.preventDefault()
          if (!$('alias').value.trim()) return
          records.setItem('alias:' + book.id, $('alias').value.trim())
          $('renamePanel').close()
          refreshShelf()
        }
        $('renamePanel').showModal()
      }
      bookMenu(button, book, [rename, remove], refreshShelf, chooseBinding, ()=>selectBook(book))
    } else {
      const hide = document.createElement('button')
      hide.textContent = '移除示例'
      hide.onclick = () => { if (confirm('从书架移除此示例？')) { records.setItem('hide-' + book.id, '1'); drawBooks() } }
      bookMenu(button, book, [hide], refreshShelf, chooseBinding)
    }
    ui.bookList.append(card)
  }
}

function renderParagraphs({ start, end }) {
  const fragment = document.createDocumentFragment()
  for (let i = start; i < end; i++) {
    const para = paragraphs[i]
    const p = document.createElement('p')
    p.textContent = convert ? convert(para.text) : para.text
    p.dataset.index = i
    if (convert) p.offsets = offsets(para.text, p.textContent, convert)
    p.dataset.start = para.start + Math.max(0, activeText.slice(para.start, para.start + para.length).indexOf(para.text))
    fragment.append(p)
  }
  ui.txtParagraphs.replaceChildren(fragment)
  paint(activeBook, paragraphs)
}
function showTextSpread(page, position) {
  spreadPage = clamp(page, 0, spreadCount - 1)
  ui.txtReader.scrollLeft = spreadPage * spreadWidth
  const offset = position ?? offsetAtSpread(ui.txtReader, ui.txtParagraphs, spreadPage) ?? textSection.start
  activeBook.progress = { offset }
  updateTextProgress()
}
function layoutTextSpread(offset) {
  ui.txtTopSpacer.style.height = ui.txtBottomSpacer.style.height = '0px'
  ui.txtBottomSpacer.style.width = '0px'
  ui.txtReader.scrollTop = ui.txtReader.scrollLeft = 0
  // Reuse annotated nodes on resize and font changes, including a live selection.
  if (renderedSpread?.rows !== paragraphs || renderedSpread.convert !== convert) {
    renderParagraphs({ start: 0, end: paragraphs.length })
    renderedSpread = { rows: paragraphs, convert }
  }
  spreadWidth = spreadWidthOf(ui.txtReader)
  spreadHeight = ui.txtReader.clientHeight
  if (!spreadWidth || !spreadHeight) return
  // scrollWidth also includes the old spacer and annotation overflow.
  const columns = spreadEnabled() ? 2 : 1
  leaves = 1 + spreadForOffset(ui.txtReader, ui.txtParagraphs, textSection.end, columns)
  spreadCount = Math.ceil(leaves / columns)
  const full = spreadCount - 1
  const boundary = full && offsetAtSpread(ui.txtReader, ui.txtParagraphs, full)
  measureWindow(leaves, boundary ? (boundary - textSection.start) / (full * columns) :
    (textSection.end - textSection.start) / leaves, columns)
  ui.txtBottomSpacer.style.width = spreadCount * spreadWidth + 'px'
  showTextSpread(spreadForOffset(ui.txtReader, ui.txtParagraphs, offset), offset)
}
function renderTextWindow(force = false, scrollTop = ui.txtReader.scrollTop) {
  if (!virtual) return
  const range = virtual.range(scrollTop, ui.txtReader.clientHeight)
  if (!force && range.start === visibleRange.start && range.end === visibleRange.end) return
  visibleRange = range
  ui.txtTopSpacer.style.height = `${virtual.prefix[range.start]}px`
  ui.txtBottomSpacer.style.height = `${virtual.prefix.at(-1) - virtual.prefix[range.end]}px`
  renderParagraphs(range)
  let changed = false
  for (const p of ui.txtParagraphs.children) {
    const i = Number(p.dataset.index)
    const measured = p.getBoundingClientRect().height + parseFloat(getComputedStyle(p).marginBottom)
    if (Math.abs(virtual.heights[i] - measured) > 2) { virtual.heights[i] = measured; changed = true }
  }
  if (changed) {
    virtual.rebuild()
    ui.txtTopSpacer.style.height = `${virtual.prefix[range.start]}px`
    ui.txtBottomSpacer.style.height = `${virtual.prefix.at(-1) - virtual.prefix[range.end]}px`
  }
}
function createLayout() {
  return new VirtualText(paragraphs, ui.txtContent.clientWidth, parseInt(ui.txtContent.style.fontSize),
    parseFloat(ui.txtContent.style.getPropertyValue('--spacing')) || 2)
}
function changeFlow() {
  curl?.cancel()
  if (!activeBook || ui.readerView.hidden || !ui.openStatus.hidden) return
  activeTurn?.skipTransition()
  finishPendingTurn?.()
  if (activeBook.type === 'pdf') {
    trackPdfScroll()
    return buildPdfPages()
  }
  if (activeBook.type === 'txt') {
    if (!textPaged && ui.txtReader.scrollTop !== lastTextScrollTop) trackTextPosition()
    return buildTextSection(activeBook.progress?.offset || 0)
  }
  stylePublication()
}
function reflow() {
  curl?.cancel()
  if (activeBook?.type !== 'txt' || ui.txtReader.hidden) return stylePublication()
  restoreTextPosition()
}
let curl
function previewTurn(delta) {
  const columns = spreadEnabled() ? 2 : 1
  if (activeBook?.type === 'txt' && !restoring) {
    const target = spreadPage + delta
    let rows
    if (target < 0 || target >= spreadCount) {
      const offset = delta > 0 ? textSection.end : textSection.start-1
      if (offset < 0 || offset >= activeText.length) return
      try {
        rows = textWindow(activeText,offset,TEXT_WINDOW_CHARS/5).paragraphs.map(p=>convert?convert(p.text):p.text)
      } catch { return }
    }
    return [ui.txtReader,textFace(ui.txtReader,spreadPage),textFace(ui.txtReader,rows && delta>0 ? 0 : target,rows)]
  }
  if (activeBook?.type === 'pdf') {
    const index = Math.floor((activeBook.progress.page-1)/columns)*columns
    const sheet = i => columns===2 ? pdfPages[i].element.parentElement : pdfPages[i].element
    const target = index+delta*columns
    if (pdfPages[target]?.canvas) return [ui.pdfReader,pdfFace(sheet(index)),pdfFace(sheet(target))]
  }
}
function flip(delta) {
  if ($('turn').value==='curl' && ui.readerView.classList.contains('quiet')) return curl.auto(delta)
  return advance(delta)
}
function advance(delta) {
  if (activeBook?.type === 'pdf') {
    const page = activeBook.progress.page
    if (!ui.pdfPages.classList.contains('spreads')) return changePdfPage(delta)
    const first = page - (page - 1) % 2
    const target = first + 2 * delta
    if (target >= 1 && target <= pdfPages.length) return changePdfPage(target - page)
    return
  }
  if (activeBook?.type !== 'txt') return $(delta > 0 ? 'nextLeaf' : 'prevLeaf').click()
  if (textPaged) {
    if (restoring || !getSelection().isCollapsed || !$('pick').hidden) return
    // Finish a queued snapshot before computing the destination of a rapid second tap.
    if (activeTurn) {
      activeTurn.skipTransition()
      finishPendingTurn?.()
    }
    const target = spreadPage + delta
    if (target < 0 && textSection.start > 0 || target >= spreadCount && textSection.end < activeText.length) {
      activeBook.progress = { offset: delta > 0 ? textSection.end : textSection.start - 1 }
      buildTextSection(activeBook.progress.offset)
    } else if (target >= 0 && target < spreadCount) {
      animateTextTurn(delta, () => showTextSpread(target))
      queueSave()
    }
    return
  }
  const step = ui.txtReader.clientHeight - parseFloat(getComputedStyle(ui.txtContent).lineHeight)
  ui.txtReader.scrollBy(0, delta * Math.max(1, step))
}
let activeTurn, finishPendingTurn
function animateTextTurn(delta, turn) {
  const mode = $('turn').value
  if (!['cover','swipe'].includes(mode) || matchMedia('(prefers-reduced-motion: reduce)').matches) return turn()
  // Animate a viewport snapshot, never duplicate a whole multicolumn document.
  if (!document.startViewTransition || activeTurn) return turn()
  const book = activeBook, rows = paragraphs, page = spreadPage
  const root = document.documentElement
  root.dataset.turn = mode
  root.style.setProperty('--turn-distance', delta > 0 ? '100%' : '-100%')
  const commit = () => {
    if (finishPendingTurn !== commit) return
    finishPendingTurn = null
    if (book === activeBook && rows === paragraphs && textPaged && page === spreadPage) {
      turn()
      queueSave()
    }
  }
  finishPendingTurn = commit
  activeTurn = document.startViewTransition(commit)
  activeTurn.ready.catch(() => {}) // skipTransition rejects ready even on a successful update.
  activeTurn.finished.finally(() => {
    activeTurn = null
    delete root.dataset.turn
    root.style.removeProperty('--turn-distance')
  })
}
async function readRange(book,offset,limit){
  if(book!==activeBook)throw Error('已停止打开')
  if(desktop)return new Uint8Array(await desktop.readChunk(book.id,offset,limit))
  if(android)return android.stream.read(book,offset,limit)
  return new Uint8Array(await book.blob.slice(offset,offset+limit).arrayBuffer())
}
let preferences
async function loadText(book,encoding,preview) {
  if(book.size>5*1048576 && book.size<=52428800) {
    const read=(offset,limit)=>readRange(book,offset,limit)
    const db=await browserRecords().catch(()=>null)
    const index=await indexedText(book.size,read,encoding,JSON.parse(records.getItem('toc:'+book.id)||'[]'),db && {...db,hash:book.contentHash,mtime:book.mtime||book.lastModified},preview).finally(()=>db?.close())
    await index.load(book.progress.offset)
    return index
  }
  return decodeText(await readBytes(book),encoding).replace(/\r\n?/g,'\n')
}
function buildText() {
  ui.txtContent.style.fontSize = `${clamp(Number(records.getItem('link-font-size')) || 18, 14, 30)}px`
  ui.fontValue.textContent = parseInt(ui.txtContent.style.fontSize)
  return buildTextSection(activeBook.progress?.offset || 0)
}
let sectionRequest=0
async function buildTextSection(offset) {
  const request=++sectionRequest
  if(activeText.load) {
    restoring=true
    try {
      await activeText.load(offset)
      if ((offset + 1) % TEXT_WINDOW_CHARS === 0 && /[\uDC00-\uDFFF]/.test(activeText.slice(offset + 1, offset + 2))) {
        await activeText.load(offset + 1)
      }
    }
    catch(e){restoring=false;toast(e.message);return}
    if(!activeBook || request!==sectionRequest) return
  }
  // Keep spread DOM bounded. This divisor aligns with indexedText's read windows.
  textSection = textWindow(activeText, offset, paged() ? TEXT_WINDOW_CHARS / 5 : TEXT_WINDOW_CHARS)
  paragraphs = textSection.paragraphs
  if (!paragraphs.length) paragraphs = [{ text: '这个文件没有可显示的文字。', start: 0, length: 0 }]
  restoreTextPosition(offset)
  queueSave()
}
function restoreTextPosition(offset = activeBook.progress?.offset || 0) {
  restoring = true
  textPaged = paged()
  setFlow(ui.txtReader, trackTextPosition)
  ui.txtReader.classList.toggle('spread', textPaged)
  if (textPaged) {
    virtual = null
    layoutTextSpread(offset)
    requestAnimationFrame(() => { restoring = false })
    return
  }
  ui.txtReader.scrollLeft = 0
  ui.txtBottomSpacer.style.width = ''
  renderedSpread = null
  virtual = createLayout()
  visibleRange = { start: -1, end: -1 }
  const anchor = activeBook.progress?.anchor
  const anchorOffset = Number.isFinite(anchor?.start) && anchor.start >= textSection.start && anchor.start < textSection.end ? anchor.start : offset
  const target = () => anchorOffset === 0 ? 0 : virtual.positionForOffset(anchorOffset) + parseFloat(getComputedStyle(ui.txtContent).paddingTop)
  renderTextWindow(true, target())
  // Rendering replaces estimated paragraph heights with measured heights.
  ui.txtReader.scrollTop = target()
  if (anchorOffset === anchor?.start) {
    const alignAnchor = () => {
      const paragraph = [...ui.txtParagraphs.children].find(element => paragraphs[Number(element.dataset.index)]?.start === anchor.start)
      if (!paragraph) return
      const lineHeight = parseFloat(getComputedStyle(paragraph).lineHeight)
      const anchorY = anchor.y * (Number.isFinite(anchor.lineHeight) && anchor.lineHeight > 0 ? lineHeight / anchor.lineHeight : 1)
      ui.txtReader.scrollTop += paragraph.getBoundingClientRect().top - ui.txtReader.getBoundingClientRect().top - anchorY
    }
    alignAnchor()
    renderTextWindow()
    alignAnchor()
  }
  requestAnimationFrame(() => { lastTextScrollTop = ui.txtReader.scrollTop; restoring = false })
  updateTextProgress()
}
function visibleTextAnchor() {
  const readerTop = ui.txtReader.getBoundingClientRect().top
  for (const element of ui.txtParagraphs.children) {
    const rect = element.getBoundingClientRect()
    if (rect.bottom <= readerTop) continue
    const paragraph = paragraphs[Number(element.dataset.index)]
    if (!paragraph) return null
    return { start: paragraph.start, y: rect.top - readerTop, lineHeight: parseFloat(getComputedStyle(element).lineHeight) }
  }
  return null
}
function trackTextPosition() {
  if (!activeBook || activeBook.type !== 'txt' || !virtual || restoring || textPaged) return
  const top = ui.txtReader.scrollTop
  const movement = top - lastTextScrollTop
  lastTextScrollTop = top
  if (Date.now() - textSwitchAt > 400) {
    if (movement > 2 && top + ui.txtReader.clientHeight >= ui.txtReader.scrollHeight - 32 && textSection.end < activeText.length) {
      textSwitchAt = Date.now()
      activeBook.progress = { offset: textSection.end }
      buildTextSection(textSection.end)
      queueSave()
      return
    }
    if (movement < -2 && top <= 12 && textSection.start > 0) {
      textSwitchAt = Date.now()
      activeBook.progress = { offset: textSection.start - 1 }
      buildTextSection(textSection.start - 1)
      queueSave()
      return
    }
  }
  renderTextWindow()
  const position = Math.max(0, ui.txtReader.scrollTop - parseFloat(getComputedStyle(ui.txtContent).paddingTop) + 24)
  activeBook.progress = { offset: clamp(virtual.offsetAt(position), textSection.start, textSection.end), anchor: visibleTextAnchor() }
  activeBook.textLength = activeText.length
  updateTextProgress()
  queueSave()
}

function clearPdfPages() {
  ++pdfGeneration
  pdfObserver?.disconnect(); pdfObserver = null
  for (const state of pdfPages) {
    ++state.token
    state.task?.cancel()
    if (state.canvas) { state.canvas.width = 0; state.canvas.height = 0; state.canvas.remove() }
  }
  pdfPages = []
  ui.pdfPages.replaceChildren()
}
// A paginated sheet must fit both axes. Keep the continuous zoom for the return trip.
function visiblePdfZoom() {
  return paged() ? Math.min(1, pdfZoom) : pdfZoom
}
function pdfScale(width, height) {
  const spread = ui.pdfPages.classList.contains('spreads')
  const available = (ui.pdfReader.clientWidth - (spread ? 72 : 64)) / (spread ? 2 : 1)
  const fit = paged() ? Math.min(available / width, (ui.pdfPages.clientHeight - 2) / height) : available / width
  return Math.min(1.5, Math.max(paged() ? .001 : .2, fit)) * visiblePdfZoom()
}
async function renderPdfPage(state) {
  if (!pdfDocument || state.loading || state.canvas) return
  state.loading = true
  const token = ++state.token
  const generation = pdfGeneration
  let page
  try {
    page = await pdfDocument.getPage(state.number)
    if (token !== state.token || generation !== pdfGeneration) return
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: pdfScale(base.width, base.height) })
    const ratio = window.devicePixelRatio || 1
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-label', `PDF 第 ${state.number} 页`)
    canvas.width = Math.floor(viewport.width * ratio); canvas.height = Math.floor(viewport.height * ratio)
    canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`
    state.task = page.render({ canvasContext: canvas.getContext('2d'), viewport, transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0] })
    await state.task.promise
    if (token !== state.token || generation !== pdfGeneration) return
    state.element.style.width = `${viewport.width}px`
    state.element.style.height = `${viewport.height}px`
    state.element.querySelector('.pdf-page-error').hidden = true
    state.element.append(canvas)
    state.canvas = canvas
    if (ui.pdfReader.classList.contains('trim')) trim(canvas)
    const layer = document.createElement('div')
    layer.dataset.page=state.number
    layer.className = 'textLayer'
    layer.style.setProperty('--total-scale-factor', viewport.scale)
    state.element.append(layer)
    const text = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport })
    await text.render().catch(() => layer.remove())
    if(layer.isConnected) paint(activeBook,paragraphs)
    page.cleanup()
  } catch (error) {
    if (token !== state.token || generation !== pdfGeneration || error.name === 'RenderingCancelledException') return
    state.element.querySelector('.pdf-page-error').hidden = false
    console.error(error)
  } finally { if (token === state.token) { state.loading = false; state.task = null } }
}
function trim(canvas) {
  const w = canvas.width, h = canvas.height
  const pixels = canvas.getContext('2d').getImageData(0,0,w,h).data
  let edge = Math.floor(w * .14)
  for (let y = 0; y < h && edge; y += 3) for (let x = 0; x < edge; x++) {
    if ([x,w-1-x].some(col => pixels[4*(w*y+col)] < 222)) { edge = x; break }
  }
  canvas.parentElement.style.setProperty('--crop', Math.max(0, edge / w * 100 - 1) + '%')
}
function unloadPdfPage(state) {
  state.element.querySelector('.textLayer')?.remove()
  ++state.token
  state.task?.cancel(); state.task = null; state.loading = false
  if (state.canvas) { state.canvas.width = 0; state.canvas.height = 0; state.canvas.remove(); state.canvas = null }
}
async function buildPdfPages() {
  if (!pdfDocument) return
  const current = activeBook.progress?.page || 1
  const spread = spreadEnabled()
  clearPdfPages()
  ui.pdfPages.classList.toggle('spreads', spread)
  ui.pdfReader.classList.toggle('spread', spread)
  setFlow(ui.pdfReader, trackPdfScroll)
  const generation = pdfGeneration
  const first = await pdfDocument.getPage(1)
  if (generation !== pdfGeneration) return
  const base = first.getViewport({ scale: 1 })
  const viewport = first.getViewport({ scale: pdfScale(base.width, base.height) })
  const fragment = document.createDocumentFragment()
  let pair
  for (let number = 1; number <= pdfDocument.numPages; number++) {
    const element = document.createElement('section')
    element.className = 'pdf-page'
    element.dataset.page = number
    element.setAttribute('aria-label', `PDF 第 ${number} 页`)
    element.style.width = `${viewport.width}px`
    element.style.height = `${viewport.height}px`
    const error = document.createElement('span'); error.className = 'pdf-page-error'; error.hidden = true; error.textContent = `第 ${number} 页加载失败`
    element.append(error)
    const state = { number, element, token: 0, task: null, loading: false, canvas: null }
    pdfPages.push(state)
    if (spread && number % 2 === 1) {
      pair = document.createElement('div')
      pair.className = 'pdf-spread'
      pair.style.minHeight = Math.max(1, ui.pdfPages.clientHeight - 2) + 'px'
      fragment.append(pair)
    }
    const container = spread ? pair : fragment
    container.append(element)
  }
  ui.pdfPages.append(fragment)
  ui.pdfLoading.hidden = true
  positionPdf(current)
  pdfObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const state = pdfPages[Number(entry.target.dataset.page) - 1]
      if (!state || state.element !== entry.target) continue
      if (entry.isIntersecting) renderPdfPage(state)
      else if (!nearPdf(state)) unloadPdfPage(state)
    }
  }, { root: ui.pdfReader, rootMargin: '700px 0px' })
  for (const state of pdfPages) pdfObserver.observe(state.element)
  updatePdfControls()
}
function updatePdfControls() {
  const page = activeBook.progress?.page || 1, total = pdfDocument?.numPages || 1
  const spread = ui.pdfPages.classList.contains('spreads')
  const left = spread ? page - (page - 1) % 2 : page
  const right = spread ? Math.min(left + 1, total) : page
  folio(left,total,spread ? 2 : 1)
  ui.pageLabel.textContent = `${left === right ? page : left + '–' + right} / ${total}`
  ui.prevPage.disabled = left <= 1
  ui.nextPage.disabled = right >= total
  ui.pdfReader.classList.toggle('magnified', visiblePdfZoom() > 1)
  ui.zoomIn.disabled = paged() && pdfZoom >= 1
  ui.zoomIn.title = ui.zoomIn.disabled ? '切换到连续滚动可放大查看' : ''
  ui.zoomValue.textContent = `${Math.round(visiblePdfZoom() * 100)}%`
  ui.readingStatus.textContent = `第 ${page} 页，共 ${total} 页`
  updateProgress(right, total)
}
async function changePdfPage(delta) {
  if (!pdfDocument || !activeBook || !pdfPages.length) return
  activeBook.progress = { page: clamp((activeBook.progress?.page || 1) + delta, 1, pdfDocument.numPages) }
  positionPdf(activeBook.progress.page)
  updatePdfControls(); queueSave()
}
function nearPdf(state) {
  if ($('turn').value !== 'curl' || !activeBook) return false
  const n = spreadEnabled()?2:1
  return Math.abs(Math.floor((state.number-1)/n)-Math.floor((activeBook.progress.page-1)/n))<=1
}
function positionPdf(page) {
  const state = pdfPages[page - 1]
  if (!paged()) {
    ui.pdfReader.scrollTop = pdfPageTop(state)
    return
  }
  // Only the current sheet participates in layout, even at the end of a book.
  const sheet = ui.pdfPages.classList.contains('spreads') ? state.element.parentElement : state.element
  ui.pdfPages.querySelector(':scope > .current')?.classList.remove('current')
  sheet.classList.add('current')
  if ($('turn').value === 'curl') {
    for (const state of pdfPages) {
      if (nearPdf(state)) renderPdfPage(state)
      else if (state.canvas || state.loading) unloadPdfPage(state)
    }
  }
  ui.pdfReader.scrollTop = 0
  ui.pdfReader.scrollLeft = 0
}
function pdfPageTop(state) {
  return state.element.offsetTop + (ui.pdfPages.classList.contains('spreads') ? state.element.parentElement.offsetTop : 0)
}
function trackPdfScroll() {
  if (ui.readerView.classList.contains('paged')) return
  if (!pdfDocument || !pdfPages.length || activeBook?.type !== 'pdf') return
  const probe = ui.pdfReader.scrollTop + ui.pdfReader.clientHeight * .35
  let lo = 0, hi = pdfPages.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (pdfPageTop(pdfPages[mid]) <= probe) lo = mid + 1
    else hi = mid
  }
  const last = pdfPages.at(-1).element
  const page = last.getBoundingClientRect().bottom <= ui.pdfReader.getBoundingClientRect().bottom + 1 ? pdfPages.length : clamp(lo, 1, pdfPages.length)
  if (ui.pdfPages.classList.contains('spreads') && Math.floor((page - 1) / 2) === Math.floor(((activeBook.progress?.page || 1) - 1) / 2)) return
  if (page === activeBook.progress?.page) return
  activeBook.progress = { page }; updatePdfControls(); queueSave()
}
async function releasePdf() { clearPdfPages(); if (pdfDocument) { const old = pdfDocument; pdfDocument = null; await old.destroy() } }

function endPreview() {
  preview = null
  $('preview').hidden = true
}
function jump(at) {
  if (!preview) {
    saveCurrent()
    preview = structuredClone(activeBook.progress)
    $('preview').hidden = false
  }
  ui.readerView.classList.add('quiet')
  if (!['txt','pdf'].includes(activeBook.type)) {
    const view=document.querySelector('foliate-view')
    return typeof at==='string'?view.goTo(at):view.goToFraction(at/activeBook.pageCount)
  }
  if (activeBook.type === 'pdf') return changePdfPage(at - activeBook.progress.page)
  const offset = clamp(at, 0, activeText.length)
  activeBook.progress = { offset }
  buildTextSection(offset)
}
async function openBook(id,initialOffset) {
  if (ui.syncNow.disabled) return
  if (!ui.syncPanel.hidden) await toggleSyncPanel()
  $('focusStop').click()
  const token = ++opening
  if (!await flushSave()) return
  await releasePdf()
  try {
    const book = await fetchBook(id)
    if (token !== opening) return
    if (!book) { showShelf(); return }
    $('topVoice').hidden = $('listen').disabled = $('codec').hidden = book.type !== 'txt'
    $('crop').hidden = $('outline').hidden = $('invert').hidden = book.type !== 'pdf'
    textPaged = false
    ui.readerView.classList.remove('book-spread', 'paged')
    activeBook = book; activeBook.lastOpenedAt = Date.now()
    $('navOpen').lastChild.textContent = '目录'
    ui.readerView.dataset.format = book.type
    for(const direction of ['prev','next']){
      $(direction+'Chapter').hidden=book.type!=='txt'
      $(direction+'Page').hidden=book.type!=='pdf'
      $(direction+'Leaf').hidden=['txt','pdf'].includes(book.type)
    }
    ui.bookTitle.textContent = title(book); ui.formatBadge.textContent = book.type.toUpperCase()
    ui.txtContent.style.fontSize=clamp(Number(records.getItem('link-font-size'))||18,14,30)+'px'
    ui.fontValue.textContent=parseInt(ui.txtContent.style.fontSize)
    ui.txtControls.hidden = book.type === 'pdf'; ui.pdfControls.hidden = book.type !== 'pdf'
    ui.txtReader.hidden = true; ui.pdfReader.hidden = true; ui.pdfPageControls.hidden = book.type !== 'pdf'
    ui.openStatus.hidden = false
    ui.openStatus.textContent = `正在打开《${title(book)}》…大文件可能需要几秒`
    dismissed = false
    $('finish').hidden = true
    if(book.type==='txt') ui.txtReader.append($('finish'))
    else if(book.type==='pdf') ui.pdfReader.append($('finish'))
    else ui.readerView.append($('finish'))
    ui.readerView.classList.add('quiet')
    showReader()
    if (book.type === 'txt') {
      const text=await loadText(book,book.encoding||'auto',async first=>{
        if(token!==opening || book.progress.offset)return
        const page=document.createElement('article')
        page.className='first-page'
        page.textContent=first.slice(0,4000)
        ui.openStatus.replaceChildren(page)
        await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
      })
      if (token !== opening) return
      ui.encodingSelect.value = book.encoding || 'auto'
      activeText = text
      if(initialOffset!=null)book.progress={offset:clamp(initialOffset,0,text.length)}
      ui.readingStatus.textContent = '连续滚动阅读'
      ui.txtReader.hidden = false
      await buildText(); activeBook.textLength = activeText.length
    } else if (book.type !== 'pdf') {
      $('navOpen').lastChild.textContent = '目录'
      const file = book.blob || (book.type==='epub' && book.size>5242880
        ? rangeFile(book,(offset,limit)=>readRange(book,offset,limit))
        : new File([await readBytes(book)], book.name.toLowerCase()))
      await openPublication(book, file, page => { updateProgress(page, book.pageCount); queueSave() })
    } else {
      ui.pdfLoading.hidden = false; ui.pdfLoading.textContent = '正在打开 PDF…'
      pdfDocument = android
        ? await pdfjs.getDocument({ url: await android.pdfUrl(book) }).promise
        : await pdfjs.getDocument({ data: await readBytes(book) }).promise
      if (token !== opening) { await releasePdf(); return }
      activeBook.pageCount = pdfDocument.numPages
      activeBook.progress = { page: clamp(activeBook.progress?.page || 1, 1, pdfDocument.numPages) }
      pdfZoom = 1; updatePdfControls(); ui.pdfReader.hidden = false; await buildPdfPages(); trackPdfScroll()
    }
    ui.openStatus.hidden = true
    preferences.begin(book)
    queueSave()
  } catch (error) {
    if(token!==opening)return
    closePublication(); console.error(error); activeBook = null; ui.openStatus.hidden = true; showShelf(); toast(`文件打开失败：${error.message}`)
  }
}
async function returnToShelf() {
  ++opening
  $('focusStop').click()
  trackPdfScroll()
  trackTextPosition()
  if (!await flushSave()) return false
  stopVoice()
  if (readerOwnsFullscreen && document.fullscreenElement) await document.exitFullscreen().catch(() => {})
  $('autoScroll').checked=false
  $('pick').hidden=true
  preferences.begin(null)
  closePublication()
  endPreview()
  await releasePdf()
  curl?.cancel()
  activeBook = null
  ++sectionRequest
  activeText=''
  virtual = renderedSpread = null
  showShelf()
  await refreshShelf()
  return true
}
async function deleteBook(book) {
  let everywhere = false
  if (desktop || android) {
    const dialog = $('removeChoice')
    dialog.returnValue = 'cancel'
    dialog.showModal()
    await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }))
    if (dialog.returnValue === 'cancel' || dialog.returnValue === 'skip') return
    everywhere = dialog.returnValue === 'all'
  }
  if (!window.confirm(`从书架删除“${title(book)}”？可在书架回收站恢复，保留 7 天，原文件不受影响。`)) return
  try {
    if (!ui.syncPanel.hidden) await toggleSyncPanel()
    if (activeBook?.id === book.id && !await returnToShelf()) return
    if (desktop) await desktop.removeBook(book.id, everywhere); else if (android) await android.removeBook(book.id, everywhere); else await removeBook(book.id)
    await refreshShelf(); toast('已从书架删除')
  } catch (error) { toast(`删除失败：${error.message}`) }
}
async function saveLocalDocument(file, type, hash, entry, coverStyle = Math.floor(Math.random() * 9)) {
  if (desktop) {
    const { imported, errors } = await desktop.saveImport(entry.index, hash, coverStyle)
    if (!imported.length) {
      const error = Error()
      if (errors[0]?.includes('内容已在书架中')) error.code = 'duplicate'
      throw error
    }
    return imported[0].id
  }
  if (android) {
    try { return (await android.importFile(file, null, null, false, coverStyle)).id }
    catch (error) {
      if (error.message === '书籍已在书架中') error.code = 'duplicate'
      throw error
    }
  }
  const book = { id: crypto.randomUUID(), name: file.name, type, blob: file, size: file.size,
    coverStyle, contentHash: hash, createdAt: Date.now(), lastOpenedAt: 0,
    progress: type === 'txt' ? { offset: 0 } : { page: 1 }, encoding: 'auto' }
  await saveBook(book)
  return book.id
}
let importing = false
async function importFiles(entries, load = async file => file) {
  if (!entries.length) return
  const batch = entries.length > 1
  const dialog = $('importResult')
  const status = $('importStatus')
  const reasons = $('importReasons')
  const meter = $('importProgress')
  const close = $('importDone')
  try {
    if (batch) {
      close.hidden = true
      meter.hidden = false
      meter.max = entries.length
      meter.value = 0
      status.textContent = '正在准备导入…'
      reasons.replaceChildren()
      dialog.showModal()
    }
    const result = await importDocuments(entries, {
      existing: await listBooks(), load,
      async legacyHash(book) {
        const item = await fetchBook(book.id)
        return hashBlob(item.blob || rangeFile(item, async (offset, length) => desktop
          ? new Uint8Array(await desktop.readChunk(item.id, offset, length))
          : android.stream.read(item, offset, length)))
      },
      validate: (file, type) => validateDocument(file, type, pdfjs),
      save: saveLocalDocument,
      async progress(index, total) {
        if (batch) {
          status.textContent = `正在导入 ${index} / ${total}…`
          meter.value = index - 1
          await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
        }
      }
    })
    const id = result.imported.at(-1)
    if (id) await refreshShelf()
    if (batch) {
      status.textContent = `导入完成：成功 ${result.imported.length} 本，跳过重复 ${result.duplicates} 本，失败 ${result.failures.length} 本`
      for (const {name, reason} of result.failures) {
        const item = document.createElement('li')
        item.textContent = `${name}：${reason}`
        reasons.append(item)
      }
    } else {
      if (id) await openBook(id)
      toast(id ? '文件已加入书架' : result.duplicates ? '这本书已在书架中' : result.failures[0].reason)
    }
    return id
  } catch {
    if (batch) status.textContent = '无法更新书架，请重新打开应用查看已导入的书籍。'
    else toast('导入未完成，请重试')
  } finally {
    if (batch) {
      meter.hidden = true
      close.hidden = false
      if (dialog.open) close.focus()
    }
  }
}
async function runLocalImport(operation) {
  if (importing || $('importResult').open || ui.syncNow.disabled) return
  importing = true
  try { await operation() }
  catch { toast('无法打开所选文件，请重试') }
  finally { importing = false }
}
function importBooks() {
  if (!desktop) {
    if (!importing && !ui.syncNow.disabled) ui.fileInput.click()
    return
  }
  return runLocalImport(async () => {
    const entries = await desktop.importBooks()
    try {
      await importFiles(entries, async entry => {
        const { size } = await desktop.readImport(entry.index)
        if (importSizeError(size)) {
          const error = Error(importSizeError(size) || '文件无法读取')
          error.code = 'input'
          throw error
        }
        return rangeFile({ name: entry.name, size }, async (offset, length) => {
          const chunk = await desktop.readImport(entry.index, offset, length)
          if (chunk.size !== size || !chunk.data) throw Error('文件已变化')
          return chunk.data
        })
      })
    } finally { await desktop.clearImport() }
  })
}
function wireEvents() {
  $('cancelBatch').onclick=()=>{selectedBooks.clear();drawBooks()}
  $('finishBatch').onclick=()=>{
    for(const id of selectedBooks) records.setItem('shelf-done'+id,String(Date.now()))
    $('cancelBatch').click()
  }
  $('moveBatch').onclick=async()=>{
    const group=await editText('移入分组，留空取消分组')
    if(group==null) return
    for(const id of selectedBooks) records.setItem('shelf-group'+id,group.trim().slice(0,20))
    groups()
    $('cancelBatch').click()
  }
  $('removeBatch').onclick=async()=>{
    if(!confirm('仅从本机移除选中的 '+selectedBooks.size+' 本书？回收站保留 7 天，原文件不会删除。')) return
    const ids=[...selectedBooks]
    $('cancelBatch').click()
    try {
      if(!ui.syncPanel.hidden) await toggleSyncPanel()
      for(const id of ids) await (desktop||android ? (desktop||android).removeBook(id,false) : removeBook(id))
    } catch(e){ toast(e.message) }
    finally {await refreshShelf()}
  }
  let touching=false, lastFrame=0, pixels=0
  const immersive=()=>!ui.readerView.hidden && ui.readerView.classList.contains('quiet') && !document.querySelector('dialog[open]') && $('pick').hidden && !document.hidden
  $('pace').oninput=()=>{ $('paceValue').textContent=$('pace').value+'×' }
  ui.readerView.addEventListener('touchstart',()=>{touching=true},{passive:true})
  for(const name of ['touchend','touchcancel']) ui.readerView.addEventListener(name,()=>{touching=false})
  function scrollFrame(now) {
    if(!$('autoScroll').checked) return
    if(immersive() && !touching && !restoring && activeBook) {
      pixels+=Math.min(80,now-lastFrame)*.035*Number($('pace').value)
      const area=activeBook.type==='txt'?ui.txtReader:ui.pdfReader
      if(area.hidden || ui.readerView.classList.contains('paged')) {
        if(pixels>=innerHeight){flip(1);pixels=0}
      } else if(pixels>=1) {
        area.scrollTop+=Math.floor(pixels)
        pixels%=1
      }
    }
    lastFrame=now
    requestAnimationFrame(scrollFrame)
  }
  $('autoScroll').onchange=()=>{
    if($('autoScroll').checked) {
      $('more').close()
      ui.readerView.classList.add('quiet')
      requestAnimationFrame(scrollFrame)
    }
  }
  const fullscreen = $('readerFullscreen')
  if (!android && document.fullscreenEnabled) {
    fullscreen.hidden = false
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) readerOwnsFullscreen = false
      fullscreen.textContent = document.fullscreenElement ? '退出全屏' : '全屏阅读'
    })
    fullscreen.onclick = async () => {
      $('more').close()
      ui.readerView.classList.add('quiet')
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else {
          await document.documentElement.requestFullscreen()
          readerOwnsFullscreen = true
        }
      } catch { toast('当前窗口无法切换全屏') }
    }
  }
  $('volume').checked=records.getItem('volume')!=='off'
  if(android) {
    const plugin=registerPlugin('PrivateFiles')
    let volumeEnabled, fullScreen
    const apply = () => {
      const quiet = immersive()
      const volume = $('volume').checked && quiet
      if (volumeEnabled !== volume) {
        volumeEnabled = volume
        plugin.volume({ enabled: volume }).catch(() => {})
      }
      if (fullScreen !== quiet) {
        fullScreen = quiet
        plugin.immersive({ enabled: quiet }).catch(() => {})
      }
    }
    $('volume').onchange=()=>{records.setItem('volume',$('volume').checked?'on':'off');apply()}
    new MutationObserver(apply).observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','open','class']})
    document.addEventListener('visibilitychange',apply)
    window.addEventListener('linkNext',()=>{if(immersive()) flip(1)})
    window.addEventListener('linkPrevious',()=>{if(immersive()) flip(-1)})
  }
  let origin
  ui.readerView.addEventListener('touchstart', e=>{
    origin=!paged() && ui.readerView.classList.contains('quiet') && e.touches.length===1 && e.touches[0].clientY<86 ? e.touches[0].clientY:null
  },{passive:true})
  ui.readerView.addEventListener('touchmove', e=>{
    if(origin==null) return
    const dy=e.touches[0].clientY-origin
    $('pull').hidden=dy<=48
    $('pull').style.translate='0 '+Math.min(dy/2,80)+'px'
    if(dy>12 && e.cancelable) e.preventDefault()
  },{passive:false})
  for(const name of ['touchend','touchcancel']) ui.readerView.addEventListener(name,()=>{
    if(!$('pull').hidden && name==='touchend') $('addMark').click()
    $('pull').hidden=true
    origin=null
  })
  $('micro').checked = records.getItem('micro') !== '0'
  $('micro').onchange = () => {
    records.setItem('micro',$('micro').checked ? '1' : '0')
    $('edgeInfo').hidden = !$('micro').checked
  }
  $('micro').onchange()
  $('dismissEnd').onclick = () => { dismissed = true; $('finish').hidden = true }
  $('finished').onclick = () => {
    records.setItem('shelf-done'+activeBook.id,String(Date.now()))
    $('dismissEnd').click()
    toast('已标记读完')
  }
  $('backupOpen').addEventListener('click', () => {
    if (!ui.syncPanel.hidden) toggleSyncPanel()
  })
  desktop?.onExtras(async payload => {
    const result = payload.reading ? {reading:preferences.clock.merge(payload.reading)} : exchange(payload)
    await flushRecords()
    return result
  })
  study(() => ({ book:activeBook, text:activeText, paragraphs, name: activeBook && title(activeBook), chapter:$('chapterHeader').textContent, converted:!!convert }), () => [...shelfBooks, ...excerpts], offset => {
    activeBook.progress = { offset }
    const ready=buildTextSection(offset)
    queueSave()
    return ready
  }, toast,async n=>{
    $('notes').close()
    await openBook(n.book.id)
    if(activeBook?.id===n.book.id) jump(n.locator.cfi??n.locator.pdfPage??n.locator.txtOffset)
  },jump)
  navigation(() => ({ book: activeBook, text: activeText }), jump, toast, flip, async query=>{
    const results=[]
    if(pdfDocument) {
      const pdf=pdfDocument
      for(let page=1;page<=pdf.numPages && results.length<200 && $('navigate').open;page++) {
        const content=await (await pdf.getPage(page)).getTextContent()
        const text=content.items.map(item=>item.str||'').join('')
        const at=text.indexOf(query)
        if(at>=0) results.push({at:page,label:'第 '+page+' 页 · '+text.slice(Math.max(0,at-8),at+38)})
      }
    } else {
      const view=document.querySelector('foliate-view')
      for await(const section of view.search({query})) {
        for(const item of section.subitems||[]) results.push({at:item.cfi,label:[section.label,item.excerpt?.pre,query,item.excerpt?.post].join(' ')})
        if(results.length>=200 || !$('navigate').open) break
      }
    }
    return results.slice(0,200)
  })
  $('goBack').onclick = () => {
    if (activeBook.type === 'pdf') changePdfPage(preview.page - activeBook.progress.page)
    else if (activeBook.type!=='txt') document.querySelector('foliate-view').goTo(preview.cfi)
    else { activeBook.progress = preview; buildTextSection(preview.offset) }
    endPreview()
  }
  $('stay').onclick = () => { endPreview(); queueSave() }
  $('crop').onclick = () => {
    if (ui.pdfReader.classList.toggle('trim')) for (const page of pdfPages) if (page.canvas) trim(page.canvas)
  }
  $('outline').onclick = async () => {
    const entries = await pdfDocument.getOutline()
    if (!entries?.length) return toast('此 PDF 没有大纲')
    const section = $('toc').querySelector('section')
    section.replaceChildren()
    function add(items) {
      for (const item of items) {
        const el = document.createElement('button')
        el.textContent = item.title
        el.onclick = async () => {
          const dest = typeof item.dest === 'string' ? await pdfDocument.getDestination(item.dest) : item.dest
          if (!dest) return
          const index = typeof dest[0] === 'number' ? dest[0] : await pdfDocument.getPageIndex(dest[0])
          $('toc').close()
          jump(index + 1)
        }
        section.append(el)
        add(item.items || [])
      }
    }
    add(entries)
    $('toc').showModal()
  }
  typography(reflow, fn => { convert = fn; reflow() })
  $('face').dispatchEvent(new Event('change'))
  backup({ clock:preferences.clock, finish: (desktop || android)?.finishRestore, list: listBooks, read: readBytes, android, refresh: refreshShelf, restore: async (book, data) => {
    if (!desktop && !android) return saveBook({ ...book, blob: data })
    if (android) return android.importFile(new File([data], book.name), book, null, true)
    return desktop.restore(book, new Uint8Array(await data.arrayBuffer()))
  } })
  $('search').addEventListener('input', drawBooks)
  $('order').addEventListener('change', drawBooks)
  document.documentElement.dataset.theme='paper'
  const themes = document.querySelectorAll('#readingThemes button')
  function setTheme(theme) {
    theme = ({ light:'pure', dark:'dusk' })[theme] || theme
    ui.readerView.dataset.readerBg=theme
    ui.readerView.dataset.theme = theme
    stylePublication()
    themes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.theme === theme)))
  }
  setTheme(records.getItem('link-theme') || 'paper')
  themes.forEach(button => button.addEventListener('click', () => {
    $('walls').querySelector('[data-art=plain]').click()
    setTheme(button.dataset.theme)
    records.setItem('link-theme', button.dataset.theme)
  }))
  $('revoke').onclick = async () => {
    if (!confirm('撤销所有手机的连接权限？下次同步需要重新扫码。')) return
    await desktop.revoke()
    await toggleSyncPanel()
  }
  desktop?.onExpired(() => { if (!ui.syncPanel.hidden) toggleSyncPanel() })
  ui.syncToggle.hidden = !desktop && !android
  ui.syncToggle.addEventListener('click', () => toggleSyncPanel().catch(error => toast(error.message)))
  ui.syncClose.addEventListener('click', () => toggleSyncPanel().catch(error => toast(error.message)))
  ui.syncNow.addEventListener('click', syncBooks)
  desktop?.onShelfChanged(() => refreshShelf().catch(error => toast(error.message)))
  ui.scanPair.addEventListener('click', () => ui.pairImage.click())
  ui.pairImage.addEventListener('change', event => { scanPairing(event.target.files[0]); event.target.value = '' })
  ui.choosePair.addEventListener('click', () => ui.pairGallery.click())
  ui.pairGallery.addEventListener('change', event => { scanPairing(event.target.files[0]); event.target.value = '' })
  $('retrySave').addEventListener('click', () => flushSave())
  desktop?.onCloseRequested(async () => {
    trackPdfScroll()
    if (await flushSave()) { preferences.begin(null); await flushRecords(); await desktop.closeReady() }
  })
  if (android) {
    App.addListener('resume', () => preferences.pause(false))
    App.addListener('pause', () => { preferences.pause(true); trackPdfScroll(); trackTextPosition(); flushSave() })
    App.addListener('backButton',backHandler({document,toast,returnToShelf,exit:()=>App.exitApp()}))
  }
  ui.importButton.addEventListener('click', importBooks); ui.emptyImportButton.addEventListener('click', importBooks)
  ui.fileInput.addEventListener('change', event => { const files = [...event.target.files]; event.target.value = ''; runLocalImport(() => importFiles(files)) })
  $('importResult').addEventListener('cancel', event => { if ($('importDone').hidden) event.preventDefault() })
  ui.backButton.addEventListener('click', returnToShelf)
  ui.txtReader.addEventListener('followNarration', event => {
    if (!textPaged) return
    const offset = event.detail
    if (offset < textSection.start || offset >= textSection.end) return
    const page = spreadForOffset(ui.txtReader, ui.txtParagraphs, offset)
    if (page !== spreadPage) { showTextSpread(page, offset); queueSave() }
  })
  ui.encodingSelect.addEventListener('change', async () => {
    if (!activeBook || activeBook.type !== 'txt') return
    try {
      const book = activeBook, encoding = ui.encodingSelect.value
      ui.encodingSelect.value = book.encoding || 'auto'
      const text = await loadText(book,encoding)
      if (activeBook !== book) return
      const offset = Math.round(book.progress.offset * text.length / Math.max(1, activeText.length))
      await text.load?.(offset)
      if (!confirm('切换到 ' + encoding + '？预览当前位置附近的文字\n\n' + text.slice(offset, offset + 180))) return
      ui.encodingSelect.value = book.encoding = encoding
      activeText = text
      book.textLength = text.length
      contents(book,activeText,true); book.progress = { offset }; buildText(); queueSave()
    } catch (error) { toast(`编码切换失败：${error.message}`) }
  })
  for (const [button, delta] of [[ui.fontDecrease, -2], [ui.fontIncrease, 2]]) button.addEventListener('click', () => {
    if (activeBook?.type === 'pdf') return
    const offset = activeBook?.progress?.offset || 0
    const size = clamp(Number(options(records)['font-size']) + delta, 14, 30)
    records.setItem('link-font-size', size); ui.txtContent.style.fontSize = `${size}px`; ui.fontValue.textContent = size
    if(activeBook?.type!=='txt') return stylePublication()
    activeBook.progress = { ...activeBook.progress, offset }; restoreTextPosition()
  })
  for (const [button, delta] of [[ui.zoomOut, -.2], [ui.zoomIn, .2]]) button.addEventListener('click', () => { if (!pdfDocument) return; trackPdfScroll(); pdfZoom = clamp(Math.round((visiblePdfZoom() + delta) * 10) / 10, .6, 2.4); updatePdfControls(); buildPdfPages() })
  ui.prevPage.addEventListener('click', () => flip(-1)); ui.nextPage.addEventListener('click', () => flip(1))
  ui.pdfReader.addEventListener('keydown', event => { if (event.key === 'ArrowLeft') flip(-1); if (event.key === 'ArrowRight') flip(1) })
  if (!desktop) {
    let depth = 0
    window.addEventListener('dragenter', event => { event.preventDefault(); depth++; ui.dropOverlay.hidden = false })
    window.addEventListener('dragover', event => event.preventDefault())
    window.addEventListener('dragleave', event => { event.preventDefault(); if (--depth <= 0) { depth = 0; ui.dropOverlay.hidden = true } })
    window.addEventListener('drop', event => { event.preventDefault(); depth = 0; ui.dropOverlay.hidden = true; const files = [...event.dataTransfer.files]; runLocalImport(() => importFiles(files)) })
  }
  let pullStart
  const shelf = document.querySelector('.shelf-content')
  shelf.addEventListener('touchstart', event => {
    pullStart = shelf.scrollTop === 0 && event.touches.length === 1 ? event.touches[0] : null
  }, { passive: true })
  shelf.addEventListener('touchcancel', () => { pullStart = null }, { passive: true })
  shelf.addEventListener('touchend', async event => {
    const start = pullStart
    pullStart = null
    if (!start || importing || shelf.scrollTop > 0) return
    const touch = event.changedTouches[0]
    const distance = touch.clientY - start.clientY
    if (distance < 84 || distance < Math.abs(touch.clientX - start.clientX) * 1.5) return
    const message=dressText('refresh','')
    if(message)toast(message)
    try {
      await Promise.all([refreshShelf(), message && new Promise(resolve=>setTimeout(resolve,550))])
      if(!message||ui.toast.textContent===message)toast('书架已刷新')
    }
    catch { toast('刷新失败，请重试') }
  }, { passive: true })
  $('landscapeSpread').onchange = () => {
    records.setItem('landscape-spread', $('landscapeSpread').checked ? 'on' : 'off')
    changeFlow()
  }
  $('landscapeSpread').checked = defaultSpread(!!android, screen.width, screen.height, records.getItem('landscape-spread'))
  const resizeReader = () => {
    if (!activeBook || ui.readerView.hidden) return
    if (activeBook.type === 'pdf') { if (pdfDocument) buildPdfPages(); return }
    if (activeBook.type === 'txt' && textPaged && paged() &&
        spreadEnabled() === ui.readerView.classList.contains('book-spread') &&
        spreadWidth === spreadWidthOf(ui.txtReader) && spreadHeight === ui.txtReader.clientHeight) return
    reflow()
  }
  window.addEventListener('resize', resizeReader)
  new ResizeObserver(() => {
    if (activeBook?.type === 'txt' && !ui.txtReader.hidden && textPaged &&
        (spreadWidthOf(ui.txtReader) !== spreadWidth || ui.txtReader.clientHeight !== spreadHeight)) resizeReader()
  }).observe(ui.txtReader)
  window.addEventListener('beforeunload', () => { if (activeBook) { trackPdfScroll(); saveCurrent() } })
}
async function initialize() {
  const store = desktop || (android ? registerPlugin('PrivateFiles') : await browserRecords())
  await snapshotBeforeV5(store,listBooks)
  await initRecords(store, () => toast('本机记录保存失败，请检查空间'))
  localStorage.removeItem('link-sync-secret')
  curl = installCurl(previewTurn,advance)
  preferences = settings({ reflow, changeFlow, flip, book: () => activeBook, toast })
  wireEvents()
  $('copyFeedback').onclick=async()=>{
    try{
      await navigator.clipboard.writeText('Link 阅读 5.0.0 · '+(android?'Android':desktop?'Windows':'Web')+'\n操作步骤：\n实际表现：\n期望结果：')
      toast('已复制反馈模板')
    }catch{toast('剪贴板不可用')}
  }
  focus(preferences.clock,toast)
  $('lineWidth').value=records.getItem('lineWidth')||760
  $('lineWidth').oninput=()=>{
    records.setItem('lineWidth',$('lineWidth').value)
    ui.txtContent.style.setProperty('--line-limit', $('lineWidth').value+'px')
    ui.txtContent.style.maxWidth='calc('+$('lineWidth').value+'px + 2 * var(--margin))'
    if(activeBook) reflow()
  }
  $('lineWidth').oninput()
  wireExternalLinks(error => toast('无法打开链接：' + error.message))
  const trash=(desktop||android)?.recycle||recycle
  shell(drawBooks,()=>shelfBooks,trash,refreshShelf)
  await trash('list').catch(error=>toast('回收站检查失败：'+error.message))
  discover({ desktop, android, localNetwork, toast,
    reading(){
      const origin=JSON.parse(records.getItem('origin:'+activeBook.id)||'null')
      const toc=activeBook.type==='txt'?contents(activeBook,activeText):[]
      const index=toc.length?chapterIndex(toc,activeBook.progress.offset):0
      return {origin,title:origin?.title||title(activeBook),index,label:toc[index]?.label||''}
    },
    async resume(id,offset){
      if(await returnToShelf())await openBook(id,offset)
      if(activeBook?.id!==id)toast('新版本已入架，请从书架打开')
    },
    async add(file,background=false) {
    if (desktop) {
      const { imported, errors } = await desktop.addFile(file.name,new Uint8Array(await file.arrayBuffer()))
      if (!imported.length) throw Error(errors[0])
      await refreshShelf()
      if(!background)return openBook(imported[0].id)
      return imported[0].id
    }
    const type = file.name.split('.').at(-1).toLowerCase()
    const sizeError = importSizeError(file.size)
    if (sizeError) throw Error(sizeError)
    if ((await listBooks()).some(book => book.name === file.name && book.size === file.size) &&
      !confirm('已有同名同大小的《' + file.name + '》，仍导入副本？')) throw Error('这本书已在书架中')
    const id = await saveLocalDocument(file, type, android ? undefined : await hashBlob(file))
    await refreshShelf()
    if (!background) await openBook(id)
    return id
  } })
  ui.storageHint.textContent = desktop ? '书籍与阅读记录保存在这台电脑上。' : android ? '书籍与阅读记录保存在这部手机；卸载前请先备份。' : '文件和阅读记录只保存在当前浏览器。'
  try { await refreshShelf() } catch (error) { console.error(error); toast(`本地存储不可用：${error.message}`) }
}
initialize().catch(error => toast('启动失败：' + error.message))
