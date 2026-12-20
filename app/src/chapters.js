const volume = /^(?:第[〇零一二三四五六七八九十百千万两\d]+[卷部篇辑集]|卷[〇零一二三四五六七八九十百千万\d]+)(?:\s+.*)?$/
const standard = /^第\s*[〇零一二三四五六七八九十百千万两\d]{1,7}\s*[章回节话幕集折](?!我说过|曾经|中提到)/
const special = /^(?:序言|序章|楔子|引言|前言|尾声|后记|终章|番外|大结局|[序楔引前尾后终](?:$|[\s：:]))/
const number = /^(?:\d{1,4}|[一二三四五六七八九十]{1,3})[.、\s]+\S{1,30}$/
const english = /^(?:chapter|part)\s+[\divx]+/i

export function chapters(text, rule='smart', pattern='') {
  if (rule === 'split') return Array.from({length:Math.ceil(text.length/5000)},(_,i)=>({at:i*5000,label:'第 '+(i+1)+' 段'}))
  const custom = rule === 'custom' && new RegExp(pattern || '(?!)','u')
  const hits = [], fallback = [], short = []
  for (const m of text.matchAll(/[^\r\n]+/g)) {
    const label = m[0].trim()
    if (!label || label.length>45 || /[。？！，“”‘’、…!?,."']$/.test(label) && !/^第\s*[〇零一二三四五六七八九十百千万两\d]{1,7}\s*[章回节话幕集折]\s+\S/.test(label)) continue
    const line = label.replace(/^[【\[《（(☆、\s]+/,'')
    const top = volume.test(line)
    const isolated=m.index===0 || /\n[ \t]*\r?\n$/.test(text.slice(Math.max(0,m.index-8),m.index))
    const classic=/^[\p{Script=Han}]{1,10}·[\p{Script=Han} 0-9]{1,24}$/u.test(line)
    const shortTitle=isolated && /^(?:[\p{Script=Han}]{2,5}|\d{1,4})$/u.test(line)
    const entry = {label,at:m.index,depth:top ? 0 : 1}
    if (custom ? custom.test(label) : rule === 'number' ? number.test(line) :
        rule === 'standard' ? standard.test(line) : top || standard.test(line) || special.test(line) || classic) hits.push(entry)
    else if(rule==='smart' && shortTitle) short.push(entry)
    else if (rule === 'smart' && (number.test(line) || english.test(line))) fallback.push(entry)
  }
  if (hits.length<3) hits.push(...fallback)
  if(short.length>=3 && short.length>hits.length)hits.push(...short)
  hits.sort((a,b)=>a.at-b.at)
  // Only discard dense runs with evidence of a repeated front index.
  const seen = new Set()
  const result = []
  for (let i=hits.length-1;i>=0;i--) {
    const row = hits[i]
    if (!seen.has(row.label) || hits[i+1].at-row.at-row.label.length >= 80) result.push(row)
    seen.add(row.label)
  }
  return result.reverse()
}
export function chapterIndex(rows, at) {
  let lo=0, hi=rows.length
  while(lo<hi) {
    const mid=(lo+hi)>>1
    if(rows[mid].at<=at) lo=mid+1
    else hi=mid
  }
  return Math.max(0,lo-1)
}
