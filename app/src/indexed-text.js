import {chapters} from './chapters.js'
import {TEXT_WINDOW_CHARS} from './text-window.js'

// Index character coordinates independently of byte offsets and CRLF width.
// Decoded blocks are discarded after indexing. Keep only the reading window.
export async function indexedText(size,read,encoding='auto',config=[],cache=null,preview) {
  const blocks=[]
  let length=0, start=0, value='', serial=0
  const decode=async block=>{
    const bytes=await read(block.offset,block.bytes)
    return new TextDecoder(encoding,{ignoreBOM:block.offset!==0}).decode(bytes.subarray(0,block.bytes)).replace(/\r\n?/g,'\n')
  }
  let toc=[]
  const key='index:41:'+JSON.stringify([cache?.hash,size,cache?.mtime,encoding,config])
  const stored=cache?.hash && await cache.read({key}).catch(()=>null)
  if(stored?.value){
    const data=JSON.parse(stored.value)
    blocks.push(...data.blocks)
    length=data.length
    encoding=data.encoding
    toc=data.toc
  }
  for(let offset=blocks.length?size:0;offset<size;) {
    const bytes=await read(offset,offset===0?204800:1048576)
    if(!bytes.length) throw Error('文本块缺失')
    let end=bytes.length
    if(offset+end<size) {
      // A newline is safe for both supported encodings.
      const newline=bytes.lastIndexOf(10)
      if(newline>end/2) end=newline+1
      else {
        if(encoding==='auto') {
          try {new TextDecoder('utf-8',{fatal:true}).decode(bytes,{stream:true});encoding='utf-8'}
          catch {encoding='gb18030'}
        }
        if(encoding==='utf-8') {
          end--
          while(end>0 && (bytes[end]&192)===128) end--
        } else {
          let i=0
          while(i<end-4) i+=bytes[i]<129?1:bytes[i+1]>=48 && bytes[i+1]<=57?4:2
          end=i
        }
        if(bytes[end-1]===13) end--
      }
    }
    if(encoding==='auto') {
      try {new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,end));encoding='utf-8'}
      catch {encoding='gb18030'}
    }
    if(end<=0) throw Error('文本分块无效')
    const text=new TextDecoder(encoding,{ignoreBOM:offset!==0}).decode(bytes.subarray(0,end)).replace(/\r\n?/g,'\n')
    if(!offset && preview)await preview(text)
    blocks.push({offset,bytes:end,start:length,end:length+text.length})
    for(const entry of chapters(text,...config)) toc.push({...entry,at:entry.at+length,label:(' '+entry.label).slice(1)})
    length+=text.length
    offset+=end
    if(offset<size)await new Promise(resolve=>setTimeout(resolve,0))
  }
  if(!stored?.value && cache?.hash)
    await cache.write({key,value:JSON.stringify({blocks,length,encoding,toc})}).catch(()=>{})
  async function load(at) {
    const token=++serial
    const base=Math.floor(Math.min(at,Math.max(0,length-1))/TEXT_WINDOW_CHARS)*TEXT_WINDOW_CHARS
    const left=Math.max(0,base-5000),right=Math.min(length,base+TEXT_WINDOW_CHARS+5000)
    if(left>=start && right<=start+value.length) return
    const parts=[]
    for(const block of blocks) if(block.start<right && block.end>left) {
      const text=await decode(block)
      parts.push(text.slice(Math.max(0,left-block.start),right-block.start))
    }
    if(serial===token) {start=left;value=parts.join('')}
  }
  async function scan(fn) {
    const rows=[]
    for(const block of blocks) {
      const text=await decode(block)
      for(const row of fn(text)) rows.push({...row,at:block.start+row.at})
    }
    return rows
  }
  return {length,load,scan,get toc(){return toc},set toc(rows){toc=rows},
    slice(a,b=length){return value.slice(Math.max(0,a-start),Math.max(0,b-start))}}
}
