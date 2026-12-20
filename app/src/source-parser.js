import {parseHTML} from 'linkedom'
import xpath from 'xpath'
import {parsePage} from './sources.js'
export function parseSourcePage(task){
  return parsePage(task,text=>{
    const {document}=parseHTML(text)
    for(const el of document.querySelectorAll('script,style,iframe,noscript'))el.remove()
    if(task.kind==='body'){
      if(task.source.ruleContent.exclude)for(const el of document.querySelectorAll(task.source.ruleContent.exclude))el.remove()
      for(const br of document.querySelectorAll('br'))br.replaceWith('\n')
    }
    document.evaluate=(selector,root)=>xpath.select(selector,root)
    return document
  })
}
