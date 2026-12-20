const copy = {
  cat: ['橘猫正在整理书架…','把想读的书留给下次午茶','在喜欢的句子旁，留下午后随笔','一切都收拾好了，橘猫在打盹'],
  galaxy: ['星海航线校准中…','收藏一本书，点亮下一站','划下喜欢的句子，写进航行日志','航线清爽，没有待恢复的书'],
  berry: ['贴好胶带刷新中…','把想读的书贴进这页手账','摘下喜欢的句子，写一页手账','手账已整理好，没有待恢复的书'],
  forest: ['萤火引路刷新中…','收藏一本书，留作林间路标','记下喜欢的句子，收藏一片林光','林间小径很干净，没有待恢复的书']
}

export function applyDress(key){
  const shelf=document.getElementById('shelfView')
  shelf.dataset.skin=key
  shelf.classList.toggle('dressed',Object.hasOwn(copy,key))
  for(const el of document.querySelectorAll('.skinEmpty[data-empty]')){
    el.textContent=dressText(el.dataset.empty,el.dataset.fallback)
  }
  // These dialogs live outside shelfView. Never put palette variables on body.
  for(const node of document.querySelectorAll('#skin,#trash,#stats,#guide,#backupPanel,#trial,#fileDetail,#toast,#renamePanel,#importResult')){
    node.dataset.dress=Object.hasOwn(copy,key)?key:''
    if(node.id==='skin')node.dataset.palette=key
  }
}

export function emptyMessage(el,kind,fallback){
  el.dataset.empty=kind
  el.dataset.fallback=fallback
  return dressText(kind,fallback)
}

export function dressText(kind, fallback){
  const key=document.getElementById('shelfView').dataset.skin
  const index=['refresh','favorites','notes','trash'].indexOf(kind)
  return copy[key]?.[index] || fallback
}
