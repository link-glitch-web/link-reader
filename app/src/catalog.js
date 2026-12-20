export const sourceId=row=>row.rules?.url||row.sourceUrl||row.source||''
export const bookKey=row=>JSON.stringify([sourceId(row),row.url])
// 展示用户来源返回的原始顺序。
export const orderTitles = rows => rows.slice()
function numeral(s){
  if(!s)return null
  if(/^\d+$/.test(s))return Number(s)
  let value=0,digit=0
  for(const c of s.replaceAll('两','二').replaceAll('〇','零')){
    const unit={十:10,百:100,千:1000,万:10000}[c]
    if(unit){value+=(digit||1)*unit;digit=0}
    else digit=digit*10+'零一二三四五六七八九'.indexOf(c)
  }
  return value+digit
}
function parts(title){
  const text=title.normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/^[【[(☆]+/,'')
  const prefix=text.match(/^(?:第?([零一二三四五六七八九十百千万两〇\d]+)[章回节话篇]|(?:chapter)?(\d+)[.、:~-]?)/)
  return {n:numeral(prefix?.[1]||prefix?.[2]),name:text.slice(prefix?.[0].length||0).replace(/[\p{P}\p{S}]/gu,'')}
}
export function matchChapter(chapters,label,index=0){
  const target=parts(label)
  let best=-1,score=0
  chapters.forEach(({title},i)=>{
    const item=parts(title)
    const points=(target.name&&item.name===target.name?2:0)+(target.n!=null&&item.n===target.n?1:0)
    if(points>score||points&&points===score&&Math.abs(i-index)<Math.abs(best-index)){
      best=i
      score=points
    }
  })
  return {at:best<0?Math.max(0,Math.min(index,chapters.length-1)):best,matched:best>=0}
}
