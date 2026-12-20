export function offsets(original,converted,convert){
  if(original===converted || original.length===converted.length) return null
  // Re-convert prefixes only for paragraphs with length-changing phrases.
  const forward=[0],back=[0]
  let last=0
  for(let i=1;i<=original.length;i++){
    const end=Math.max(last,Math.min(converted.length,convert(original.slice(0,i)).length))
    forward.push(end)
    while(last<end) back[++last]=i
    back[end]=i
  }
  return {forward,back}
}
export function focus(clock,toast){
  const $=id=>document.getElementById(id)
  let audio,interval
  const stop=()=>{
    audio?.close()
    audio=null
    clearInterval(interval)
    $('noise').selectedIndex=0
    $('focusTime').textContent=''
  }
  $('noise').onchange=async()=>{
    audio?.close()
    const mode=$('noise').selectedIndex
    if(!mode){audio=null;return}
    const ctx=audio=new AudioContext()
    try {
      const url=[null,new URL('./water-stream.mp3',import.meta.url),new URL('./wind-breeze.mp3',import.meta.url),new URL('./nature-forest-day.mp3',import.meta.url)][mode]
      await ctx.resume()
      const bytes=await (await fetch(url)).arrayBuffer()
      if(audio!==ctx)return
      const source=ctx.createBufferSource()
      source.buffer=await ctx.decodeAudioData(bytes)
      if(audio!==ctx)return
      source.loop=true
      source.connect(ctx.destination)
      source.start()
    } catch {
      if(audio===ctx){stop();toast('环境声加载失败')}
    }
  }
  $('focusStart').onclick=()=>{
    clearInterval(interval)
    const end=Date.now()+Number($('focusLength').value)*60000
    const tick=()=>{
      const seconds=Math.ceil((end-Date.now())/1000)
      if(seconds<=0){clock.tick();stop();toast('本次专注结束');return}
      if(!document.hidden) clock.interact()
      $('focusTime').textContent=Math.floor(seconds/60)+'分 '+seconds%60+'秒'
    }
    tick()
    interval=setInterval(tick,1000)
  }
  window.addEventListener('pagehide',stop)
  $('focusStop').onclick=stop
  return stop
}
