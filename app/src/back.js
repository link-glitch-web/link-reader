export function backHandler({document, toast, exit, returnToShelf, now=Date.now}) {
  const $=id=>document.getElementById(id)
  let armed=null
  const reset=()=>{armed=null}
  document.addEventListener('pointerdown',reset,true)
  document.addEventListener('visibilitychange',reset)
  return ()=>{
    const previous=armed
    reset()
    // Focus follows the top layer, including trial opened over source selection.
    const modal=document.activeElement?.closest('dialog[open]') || document.querySelector('dialog[open]')
    if(modal){
      if(modal.id!=='importResult'||!$('importDone').hidden)modal.close('skip')
      return
    }
    if(!$('syncPanel').hidden)return $('syncClose').click()
    if(!$('readerView').hidden)return returnToShelf()
    if(!$('discover').hidden){
      if(!$('discover').dispatchEvent(new Event('exitsearch',{cancelable:true})))return
      return $('homeTab').click()
    }
    if(!$('account').hidden)return $('homeTab').click()
    if(!$('batch').hidden)return $('cancelBatch').click()
    const input=$('search')
    if(input.value||document.activeElement===input){
      input.value=''
      input.blur()
      input.dispatchEvent(new Event('input'))
      return
    }
    if($('syncNow').disabled)return
    const time=now()
    if(previous!==null&&time-previous<2000)return exit()
    armed=time
    toast('再按一次退出')
  }
}
