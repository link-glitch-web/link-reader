import {sha256} from '@noble/hashes/sha2.js'

export async function hashBlob(file){
  const digest=sha256.create()
  for(let offset=0;offset<file.size;offset+=1048576){
    digest.update(new Uint8Array(await file.slice(offset,offset+1048576).arrayBuffer()))
  }
  return Array.from(digest.digest(),b=>b.toString(16).padStart(2,'0')).join('')
}

// Subset of Blob consumed by Foliate's ZIP reader. Offsets are relative to each slice.
export function rangeFile(book,read,start=0,end=book.size){
  const size=end-start
  const bound=n=>Math.min(size,Math.max(0,n<0?size+n:n))
  return {
    name:book.name.toLowerCase(),size,type:'application/epub+zip',
    slice(from=0,to=size){
      return rangeFile(book,read,start+bound(from),start+Math.max(bound(from),bound(to)))
    },
    async text(){ return new TextDecoder().decode(await this.arrayBuffer()) },
    async arrayBuffer(){
      const data=new Uint8Array(size)
      for(let offset=0;offset<size;){
        const limit=Math.min(1048576,size-offset)
        const bytes=await read(start+offset,limit)
        if(bytes.length!==limit)throw Error('电子书分块不完整')
        data.set(bytes,offset)
        offset+=limit
      }
      return data.buffer
    }
  }
}
