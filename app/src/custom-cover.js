import { browserRecords } from './private-records.js'

async function storeCover(id, image) {
  const db = await browserRecords()
  try {
    return (await (image === undefined ? db.read({ key: 'custom-cover:' + id }) :
      db.write({ key: 'custom-cover:' + id, value: image }))).value
  } finally { db.close() }
}
export async function showCustomCover(node, id) {
  const data = await storeCover(id)
  if (!data) return
  const picture = new Image()
  picture.className = 'custom-cover'
  picture.alt = ''
  picture.src = data
  node.append(picture)
}
export async function setCustomCover(id, file) {
  if (!file) return storeCover(id, '')
  if (file.size > 20 * 1024 * 1024 || !/^image\/(jpeg|png|webp|avif|heic|heif)$/.test(file.type)) throw Error()
  // Read dimensions before requesting a bounded decode. Avoid a full-size canvas.
  const image = new Image()
  image.src = URL.createObjectURL(file)
  try {
    await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject})
    const w=image.naturalWidth, h=image.naturalHeight
    const width=Math.min(w,Math.floor(h*2/3))
    const height=Math.round(width*1.5)
    if(!width) throw Error('图片尺寸无效')
    const options={resizeWidth:540,resizeHeight:810,resizeQuality:'high'}
    const bitmap=await createImageBitmap(file,Math.floor((w-width)/2),Math.floor((h-height)/2),width,height,options)
    try {
      const canvas=document.createElement('canvas')
      for(const size of [540,480,360,240]){
        canvas.width=size
        canvas.height=size*1.5
        canvas.getContext('2d').drawImage(bitmap,0,0,size,canvas.height)
        for(const quality of [.86,.72,.56,.4]){
          const data=canvas.toDataURL('image/webp',quality)
          if(data.startsWith('data:image/webp;') && data.length<=120*1024)
            return await storeCover(id,data)
        }
      }
      throw Error('无法压缩封面')
    } finally { bitmap.close() }
  } finally { URL.revokeObjectURL(image.src) }
}
