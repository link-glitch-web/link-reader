// Isolated Electron smoke test. All book data is generated in a temporary profile.
const { app, dialog, nativeTheme }=require('electron')
const { mkdtempSync,writeFileSync,mkdirSync }=require('node:fs')
const { join }=require('node:path')
const assert=require('node:assert/strict')
const profile=mkdtempSync(join(require('node:os').tmpdir(),'link-oss-'))
process.env.LINK_READER_DATA_DIR=profile
nativeTheme.themeSource='light'
const files=['山间邮局','星河来信','风过南桥','海盐与晴天','云端的花园','远行手记','雾里灯塔','晚风轻轻','月亮慢车'].map((title,i)=>{
  const file=join(profile,title+'.txt')
  const line='清早，第一封信从山脚送来。纸上画着一条路，绕过溪水和杉林，一直通到云里。'
  writeFileSync(file,Array.from({length:32},(_,n)=>'第'+(n+1)+'章　'+title+'\n\n'+line.repeat(i+2)).join('\n\n'))
  return file
})
dialog.showOpenDialog=async()=>({canceled:false,filePaths:files})
setTimeout(()=>{ console.error('验证超时');app.exit(1) },45000)
app.on('browser-window-created',(_,win)=>{
  const page=win.webContents
  page.setBackgroundThrottling(false)
  const js=code=>page.executeJavaScript(code,true)
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const until=async code=>{
    for(let i=0;i<100;i++){if(await js(code))return;await wait(60)}
    throw Error(code+' '+await js('toast.textContent'))
  }
  const snap=async name=>{
    if(!process.env.LINK_OSS_CAPTURE)return
    await wait(600)
    const dir=join(__dirname,'../docs/images')
    mkdirSync(dir,{recursive:true})
    const {data}=await page.debugger.sendCommand('Page.captureScreenshot',{format:'png'})
    writeFileSync(join(dir,name+'.png'),Buffer.from(data,'base64'))
  }
  page.once('did-finish-load',async()=>{
    try{
      await until("!!noticeUrl.onclick && !emptyView.hidden")
      page.debugger.attach('1.3')
      await page.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:412,height:896,deviceScaleFactor:2,mobile:true})
      assert.equal(await js("bookList.querySelectorAll('.book-main').length"),0)
      const tab=id=>js("document.querySelector('#rail [data-open="+id+"]').click()")
      await tab('discover')
      await until("!discover.hidden && catalogHint.textContent.includes('还没有书源')")
      await js("lookupText.value='测试';lookup.requestSubmit()")
      await until("catalogHint.textContent.includes('自定义书源')")
      await js("lookupText.value=''")
      await js("document.querySelector('[data-open=sourcePage]').click()")
      await until("sourcePage.open && !sources.children.length && sourcePage.textContent.includes('不预装')")
      await js("sourcePage.close();homeTab.click();importButton.click()")
      await until('importResult.open && !importDone.hidden')
      await js("importDone.click();gridColumns.value='3';gridColumns.dispatchEvent(new Event('change'))")
      await until("bookList.querySelectorAll('.book-main').length===9")
      await wait(1800)
      await snap('shelf')
      await tab('account')
      await js("appearance.click();document.querySelector('#skin [data-art=forest]').click();skin.close()")
      await wait(200)
      await snap('account')
      await js("appearance.click();document.querySelector('#skin [data-art=cat]').click();skin.close()")
      await tab('discover')
      await js("document.querySelector('#history button[aria-label]')?.click()")
      await wait(200)
      await snap('discover')
      await js("document.querySelector('[data-open=sourcePage]').click()")
      // The reserved invalid domain is only a fixture. No network request is needed.
      await js("sourceText.value=JSON.stringify({url:'https://example.invalid/',name:'测试目录',books:[{title:'测试书籍',url:'https://example.invalid/1.txt'}]});subscribe.click()")
      await until("sources.innerText.includes('测试目录') && results.textContent.includes('测试书籍')")
      await js("Array.from(sources.querySelectorAll('button')).find(b=>b.textContent==='移除').click()")
      await until("!sources.children.length && catalogHint.textContent.includes('还没有书源') && !results.children.length")
      console.log('空书架、空书源、无源搜索、导入九本 TXT、自定义目录导入与移除通过')
      app.exit(0)
    }catch(e){console.error(e);app.exit(1)}
  })
})
require('../electron/main.cjs')
