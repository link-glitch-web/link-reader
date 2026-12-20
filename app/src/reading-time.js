export function dayKey(date) {
  const two = n => String(n).padStart(2, '0')
  return [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-')
}

export function duration(ms = 0) {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return seconds + ' 秒'
  const minutes = Math.floor(seconds / 60)
  return (minutes >= 60 ? Math.floor(minutes / 60) + ' 小时 ' : '') + minutes % 60 + ' 分钟'
}

// Each installation owns one monotone counter per day and per book.
// Only counters travel. Never adopt another device's writable identity.
function checkKey(key) {
  if (!/^[a-z0-9_-]{1,128}$/i.test(key) || key in Object.prototype) throw Error('统计标识无效')
}
function add(a,b) {
  if (!Number.isSafeInteger(b) || b<0 || !Number.isSafeInteger(a+b)) throw Error('阅读时长无效')
  return a+b
}
export function mergeTime(...snapshots) {
  const parts={}
  for(const snapshot of snapshots){
    if(!snapshot || typeof snapshot!=='object' || Array.isArray(snapshot)) throw Error('统计记录无效')
    for(const [id,part] of Object.entries(snapshot)){
      checkKey(id)
      const target=parts[id]??={days:{},books:{}}
      for(const [day,time] of Object.entries(part.days)){
        if(!/^\d{4}-\d\d-\d\d$/.test(day))throw Error('阅读日期无效')
        target.days[day]=Math.max(target.days[day]||0,add(0,time))
      }
      for(const [key,b] of Object.entries(part.books)){
        checkKey(key)
        if(typeof b.name!=='string')throw Error('书名无效')
        target.books[key]={name:b.name,total:Math.max(target.books[key]?.total||0,add(0,b.total))}
      }
    }
  }
  const days={},books={}
  for(const part of Object.values(parts)){
    for(const [day,time] of Object.entries(part.days))days[day]=add(days[day]||0,time)
    for(const [id,b] of Object.entries(part.books))books[id]={name:b.name,total:add(books[id]?.total||0,b.total)}
  }
  return {parts,days,books}
}

export function createClock(storage, now = Date.now) {
  const key = 'link-reading-time-v1'
  const stats = JSON.parse(storage.getItem(key) || '{}')
  stats.days??={}
  stats.books??={}
  function prepare(){
    if(!stats.local){
      stats.local=crypto.randomUUID()
      stats.parts={[stats.local]:structuredClone({days:stats.days||{},books:stats.books||{}})}
      storage.setItem(key,JSON.stringify(stats))
    }
    return stats.parts[stats.local]
  }
  function snapshot(){
    tick()
    prepare()
    return structuredClone(stats.parts)
  }
  function merge(incoming){
    const combined=mergeTime(snapshot(),incoming)
    Object.assign(stats,combined)
    storage.setItem(key,JSON.stringify(stats))
    return structuredClone(stats.parts)
  }
  let current, start, active
  function tick() {
    if (!current) return
    const time = now()
    const end = Math.min(time, active + 300000)
    if (end <= start) return
    const own=prepare()
    const counter=own.books[current.id]??={name:current.name,total:0}
    const book = stats.books[current.id] ??= { name: current.name, total: 0 }
    while (start < end) {
      const date = new Date(start)
      const day = dayKey(date)
      date.setHours(24, 0, 0, 0)
      const delta = Math.min(end, date.getTime()) - start
      stats.days[day] = (stats.days[day] || 0) + delta
      own.days[day]=(own.days[day]||0)+delta
      counter.total+=delta
      book.total += delta
      start += delta
    }
    storage.setItem(key, JSON.stringify(stats))
  }
  function read(book) {
    tick()
    current = book
    start = active = now()
  }
  function interact() {
    if (current && now() - active >= 300000) read(current)
    else active = now()
  }
  function clear() {
    delete stats.parts
    delete stats.local
    stats.books = {}
    stats.days = {}
    start = now()
    storage.removeItem(key)
  }
  return { read, tick, interact, clear, stats, snapshot, merge }
}
