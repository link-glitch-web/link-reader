const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')

function cachedElectronZip() {
  const cache = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'electron', 'Cache')
  const zip = `electron-v${require('electron/package.json').version}-win32-x64.zip`
  if (!fs.existsSync(cache)) return undefined
  for (const folder of fs.readdirSync(cache)) {
    const candidate = path.join(cache, folder, zip)
    if (fs.existsSync(candidate)) return path.dirname(candidate)
  }
  return undefined
}

module.exports = {
  outDir: path.join(__dirname, 'out'),
  packagerConfig: { name: 'LinkReaderOSS', win32metadata: { ProductName: 'Link 阅读', FileDescription: 'Link 阅读' }, icon: path.join(__dirname,'electron/link.ico'), asar: true, electronZipDir: cachedElectronZip(), ignore: [/^\/(?!dist(?:\/|$)|electron(?:\/|$)|shared(?:\/|$)|package\.json$|LICENSE$)/] },
  makers: [{ name: '@electron-forge/maker-squirrel', config: { name: 'LinkReaderOSS', setupIcon: path.join(__dirname,'electron/link.ico'), title: 'Link 阅读', exe: 'LinkReaderOSS.exe', setupExe: 'LinkReaderSetup.exe' } }]
}
