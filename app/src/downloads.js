import {browserRecords} from './private-records.js'
import {bookKey,matchChapter} from './catalog.js'
import {serialBook} from './sources.js'

export function downloads(request,parse,save,toast,star,resume){
  const $=id=>document.getElementById(id)
  const jobs=new Map()
  const storage='link-downloads-v4'
  let tail=Promise.resolve()
  const db=browserRecords()
  const open=async row=>serialBook(row.rules,row.url,request,{parse,db:await db})
  function persist(){
    localStorage.setItem(storage,JSON.stringify([...jobs.values()].map(job=>job.row)))
  }
  function enqueue(row,book,restored=false){
    const key=bookKey(row)
    if(jobs.has(key))return toast('已在下载队列中')
    const line=document.createElement('div'),status=document.createElement('span'),button=document.createElement('button'),remove=document.createElement('button')
    line.className='download-row'
    status.className='download-status'
    button.type='button'
    remove.type='button'
    remove.className='download-remove'
    remove.title='从下载列表移除（不删除已入架的书）'
    $('downloads').append(line)
    line.append(status,button,remove)
    const job={row,paused:restored,version:0}
    jobs.set(key,job)
    persist()
    function removeRow(){
      job.version++
      job.paused=true
      jobs.delete(key)
      persist()
      line.remove()
    }
    function setAction(text,action){
      button.textContent=text
      button.disabled=false
      button.onclick=action
    }
    remove.onclick=removeRow
    function schedule(){
      const version=++job.version
      remove.textContent='取消'
      remove.hidden=false
      status.textContent=row.title+' · 等待下载'
      job.paused=false
      setAction('暂停',()=>{
        if(job.paused)return schedule()
        job.paused=true
        status.textContent=row.title+' · 已暂停'
        setAction('继续',()=>schedule())
        remove.textContent='移除'
      })
      tail=tail.then(async()=>{
        try{
          if(job.paused||version!==job.version)return
          book??=await open(row)
          const wait=async()=>{if(job.paused||version!==job.version)throw Error('已暂停')}
          const file=await book.download((n,total,bytes,failed)=>{
            if(job.paused||version!==job.version)return
            status.textContent=row.title+' · 已下载 '+n+' / '+total+' 章'+(failed.length?' · 失败 '+failed.length:'')
          },{wait})
          await wait()
          setAction('保存中…',()=>{})
          button.disabled=true
          await save(row,file)
          jobs.delete(key)
          persist()
          line.classList.add('done')
          status.textContent=row.title+' · 已入架'
          remove.remove()
          setAction('关闭',()=>line.remove())
          toast(status.textContent)
        }catch(e){
          if(version!==job.version)return
          status.textContent=row.title+' · '+e.message
          job.paused=true
          setAction('继续',()=>schedule())
          remove.textContent='移除'
          remove.hidden=false
        }
      })
    }
    if(restored){status.textContent=row.title+' · 已保留下载进度';remove.textContent='移除';setAction('继续',()=>schedule())}
    else schedule()
  }
  for(const row of JSON.parse(localStorage.getItem(storage)||'[]'))enqueue(row,null,true)
  let generation=0
  async function preview(row,context){
    const token=++generation
    const book=await open(row)
    if(token!==generation||context?.closed)return
    const match=context?matchChapter(book.chapters,context.label,context.index):{at:0}
    let at=match.at
    $('matchHint').textContent=context?(match.matched?'已定位到对应章节':'未找到同名章节，请核对目录'):''
    star($('trialStar'),row)
    const trial=$('trial'),article=trial.querySelector('article')
    $('trialTitle').textContent=row.title||book.info.name
    $('trialInfo').textContent=[book.info.author||row.author,book.chapters.length+' 节',row.source].filter(Boolean).join(' · ')
    const intro=$('intro'),expand=$('expandIntro')
    intro.textContent=book.info.intro||''
    intro.classList.add('folded')
    expand.textContent='展开'
    expand.onclick=()=>{expand.textContent=intro.classList.toggle('folded')?'展开':'收起'}
    const picker=$('trialToc')
    function options(){
      const start=Math.max(0,at-60),end=Math.min(book.chapters.length,start+120)
      picker.replaceChildren(...book.chapters.slice(start,end).map((entry,i)=>new Option(entry.title,start+i)))
      if(start)picker.prepend(new Option('↑ 前 60 章',Math.max(0,start-1)))
      if(end<book.chapters.length)picker.append(new Option('↓ 后 60 章',end))
    }
    const render=async()=>{
      const index=at
      options()
      picker.value=String(index)
      $('nextTrial').disabled=index+1>=book.chapters.length
      article.textContent='加载中…'
      try{
        const text=await book.preview(index)
        if(token!==generation||at!==index || !trial.open)return
        article.textContent=text
        for(let i=index+1;i<=index+2 && i<book.chapters.length;i++)book.chapter(i).catch(()=>{})
      }catch(e){if(token!==generation||at!==index)return;article.textContent=e.message+'，可切换章节或下载后重试'}
      trial.scrollTop=0
    }
    picker.onchange=()=>{at=Number(picker.value);render()}
    $('nextTrial').onclick=()=>{at++;render()}
    const cache=$('cacheAll'),next=$('nextTrial')
    cache.textContent=context?'下载并继续阅读':'下载并加入书架'
    cache.disabled=picker.disabled=false
    const wait=async()=>{if(token!==generation||!trial.open)throw Error('已取消')}
    cache.onclick=async()=>{
      if(!context){trial.close();enqueue(row,book);$('downloads').scrollIntoView();return}
      cache.disabled=picker.disabled=next.disabled=true
      let offset=0
      try{
        const file=await book.download((done,total)=>{
          if(token===generation)$('matchHint').textContent='正在下载 '+done+' / '+total+' 章，关闭可取消'
        },{wait,index:at,locate:n=>{offset=n}})
        await wait()
        const id=await save(row,file)
        await wait()
        trial.close()
        $('alternatives').close()
        await resume(id,offset)
      }catch(e){
        if(token!==generation||!trial.open)return
        $('matchHint').textContent=e.message
        cache.disabled=picker.disabled=false
        next.disabled=at+1>=book.chapters.length
      }
    }
    trial.showModal()
    expand.hidden=intro.scrollHeight<=intro.clientHeight+1
    render()
  }
  preview.enqueue=enqueue
  return preview
}
