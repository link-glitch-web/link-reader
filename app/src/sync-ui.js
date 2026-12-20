import { records, flushRecords, bindBooks } from './private-records.js'
import { registerPlugin } from '@capacitor/core'
import { marks, mergeMarks, syncExtras } from './navigation.js'
import { syncShelf } from './sync-shelf.js'
import { createAndroidSyncClient } from './android-sync.js'

function describe(book) {
  const place = book.type === 'pdf' ? '第 ' + book.progress.page + ' 页'
    : '字符位置 ' + book.progress.offset.toLocaleString() + ' · ' + (book.encoding || 'auto')
  return place + (book.lastOpenedAt ? ' · ' + new Date(book.lastOpenedAt).toLocaleString('zh-CN') : '')
}

function choose(kind, phone, pc) {
  const dialog = document.getElementById('syncChoice')
  const form = dialog.querySelector('form')
  const heading = document.createElement('strong')
  heading.textContent = '《' + (phone || pc).name + '》'
  const hint = document.createElement('p')
  hint.textContent = kind === 'restore' ? (phone ? '电脑' : '手机') + '上已没有这本书。是否重新传回？'
    : '两端阅读位置不同。选中的位置将用于两台设备，另一处会保留为冲突备份书签。'
  form.replaceChildren(heading, hint)
  function option(value, label) {
    const button = document.createElement('button')
    button.className = 'sync-toggle'
    button.value = value
    button.textContent = label
    form.append(button)
  }
  if (kind === 'delete') {
    hint.textContent = '另一端请求全端删除。本端可能有新进度或书签，请确认是否删除本端副本。'
    option('restore', '保留并传回')
    option('delete', '确认删除本端副本')
  } else if (kind === 'settings') {
    heading.textContent = '两端阅读设置不同'
    hint.textContent = '选择要沿用的主题、字号、行距、边距和翻页方式。重启后生效。'
    option('phone', '使用手机设置')
    option('pc', '使用电脑设置')
  } else if (kind === 'restore') option('restore', '重新传回')
  else {
    option('phone', '用手机位置 · ' + describe(phone))
    option('pc', '用电脑位置 · ' + describe(pc))
  }
  option('skip', kind === 'restore' ? '不传回' : '稍后决定')
  dialog.returnValue = 'skip'
  dialog.showModal()
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }))
}

export async function syncFromPhone(ui, store, requestAccess, nativePost, clock) {
  const address = ui.syncAddress.value.trim()
  let secret = ui.syncSecret.value.trim()
  const client = createAndroidSyncClient({ address, secret, requestAccess, nativePost })
  const pin = document.getElementById('phonePin')
  if (pin.value) {
    secret = await client.pair(pin.value)
    ui.syncSecret.value = secret
    pin.value = ''
    await registerPlugin('PrivateFiles').write({ key: 'pair', value: secret })
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  const prefix = 'link-progress-' + Array.from(new Uint8Array(digest)).join('.') + '-'
  const history = {
    get: id => JSON.parse(records.getItem(prefix + id)),
    set: (id, value) => records.setItem(prefix + id, JSON.stringify(value))
  }
  ui.syncStatus.textContent = '正在连接电脑…'
  const result = await syncShelf({ store, client, history, choose,
    async backupPosition(id, position) {
      const at = position.offset ?? position.page
      const entries = marks(id)
      if (!entries.some(entry => entry.at === at)) {
        records.setItem('marks:' + id, JSON.stringify(mergeMarks(entries, [{ at, label: '冲突备份书签 · ' + at }])))
        await flushRecords()
      }
    },
    report: name => { ui.syncStatus.textContent = '正在同步《' + name + '》…' } })
  records.setItem('link-sync-address', address)
  await registerPlugin('PrivateFiles').write({ key: 'pair', value: secret })
  try {
    await bindBooks(await store.listBooks())
    const side = await syncExtras(client, store, history, () => choose('settings', {}, {}))
    if (side === 'skip') result.pending++
    if (side === 'pc' || side === 'phone') result.settings = true
  } catch { result.errors.push('书签和设置同步失败，请升级两端并返回书架后重试。') }
  try {
    const reading=clock.snapshot()
    await flushRecords()
    const response=await client.extras({ids:[],reading})
    if(!response.reading)throw Error()
    clock.merge(response.reading)
    await flushRecords()
  } catch { result.errors.push('阅读时长和热力图未同步，请更新两端后重试。') }
  const { downloaded, uploaded, updated, pending, errors } = result
  ui.syncStatus.textContent = '收到 ' + downloaded + ' 本，发送 ' + uploaded + ' 本，更新进度 ' + updated +
    ' 本，暂缓 ' + pending + ' 本。' + (result.settings ? '设置已同步，重新打开应用生效。' : '') + (errors.length ? '未完成，请重试。' + errors.join('；') : '')
}
