import { Capacitor, registerPlugin } from '@capacitor/core'
import { options } from './navigation.js'
import { applyDress } from './dress.js'

const $=id=>document.getElementById(id)
const legacy={paper:'ink',dusk:'navy',pure:'ink',parchment:'blossom'}
const darkSkins=new Set(['amoled','navy','galaxy','forest'])

export function bindAppearance(storage){
  const panel=$('skin')
  const tiles=[...panel.querySelectorAll('[data-art]')]
  const media=window.matchMedia('(prefers-color-scheme: dark)')
  const native=Capacitor.getPlatform()==='android'?registerPlugin('PrivateFiles'):null
  let config=options(storage)
  let dark=media.matches
  const current=()=>dark?'skinNight':'skinDay'
  let editing=current()
  const follows=()=>config.skinFollow==='on'
  const active=()=>follows()?(panel.open?editing:current()):'skin'
  const save=(field,value)=>{
    config[field]=value
    storage.setItem('link-'+field,value)
  }
  function render(){
    const field=active()
    const value=legacy[config[field]]||config[field]
    applyDress(value)
    $('skinFollow').checked=follows()
    $('skinSlots').hidden=!follows()
    for(const key of ['skinDay','skinNight']){
      $(key).setAttribute('aria-pressed',String(key===field))
      $(key).querySelector('strong').textContent=tiles.find(t=>t.dataset.art===config[key]).textContent
    }
    $('skinHint').textContent=!follows()?'已固定主题，不随系统切换':
      '正在设置'+(field==='skinDay'?'白日':'夜间')+'主题'+(field===current()?' · 当前系统模式':' · 关闭后恢复当前模式')
    for(const tile of tiles)tile.setAttribute('aria-pressed',String(tile.dataset.art===value))
    native?.shellBars({dark:darkSkins.has(value)}).catch(()=>{})
  }
  function changed(next){
    if(next!==dark){
      dark=next
      editing=current()
    }
    render()
  }
  $('appearance').onclick=()=>{
    editing=current()
    panel.showModal()
    panel.scrollTop=0
    render()
  }
  panel.addEventListener('close',()=>{editing=current();render()})
  $('skinFollow').onchange=e=>{
    if(!e.target.checked)save('skin',$('shelfView').dataset.skin)
    save('skinFollow',e.target.checked?'on':'off')
    editing=current()
    render()
  }
  for(const key of ['skinDay','skinNight'])$(key).onclick=()=>{editing=key;render()}
  for(const tile of tiles)tile.onclick=()=>{save(active(),tile.dataset.art);render()}
  window.addEventListener('skinrestore',()=>{config=options(storage);editing=current();render()})
  media.addEventListener('change',e=>changed(e.matches))
  window.readerDesktop?.onSystemTheme?.(changed)
  if(native){
    const sync=()=>native.systemMode().then(result=>changed(result.dark)).catch(()=>{})
    window.addEventListener('linkSystemMode',sync)
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
    sync()
  }
  render()
}
