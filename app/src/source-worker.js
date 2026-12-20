import {parseSources} from './sources.js'
import {parseSourcePage} from './source-parser.js'
self.onmessage=({data})=>{
  try{
    if(data.kind==='subscription'){
      const rows=JSON.parse(data.text)
      if(!Array.isArray(rows))return self.postMessage({result:parseSources(data.text)})
      const accepted=[]
      for(const row of rows){
        try{accepted.push(...parseSources(JSON.stringify(row)))}catch{}
        if(accepted.length>=256)break
      }
      if(!accepted.length)throw Error('没有可用的声明式规则')
      return self.postMessage({result:accepted})
    }
    self.postMessage({result:parseSourcePage(data)})}
  catch(e){self.postMessage({error:e.message})}
}
