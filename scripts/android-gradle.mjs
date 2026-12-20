import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function androidBuildEnv(env = process.env, userHome = homedir()) {
  const result = { ...env }
  const localJdkRoot = path.join(env.LOCALAPPDATA || path.join(userHome, 'AppData', 'Local'), 'Programs', 'LinkReaderJdk')
  if (existsSync(localJdkRoot)) {
    const candidates = readdirSync(localJdkRoot).filter(name => name.startsWith('jdk-21')).sort().reverse()
    const jdk = candidates.map(name => path.join(localJdkRoot, name)).find(dir => existsSync(path.join(dir, 'bin', 'java.exe')))
    if (jdk) result.JAVA_HOME = jdk
  }
  const localSdk = path.join(env.LOCALAPPDATA || path.join(userHome, 'AppData', 'Local'), 'Android', 'Sdk')
  if (!result.ANDROID_HOME && existsSync(localSdk)) result.ANDROID_HOME = localSdk
  return result
}

async function run() {
  const task = process.argv[2]
  if (!['assembleRelease', 'assembleDebug', 'testDebugUnitTest'].includes(task)) throw new Error('未知的 Android 构建任务')
  const projectDir = fileURLToPath(new URL('../android/', import.meta.url))
  const windows = process.platform === 'win32'
  const command = windows ? 'cmd.exe' : './gradlew'
  const args = windows ? ['/d', '/c', 'gradlew.bat', task, '--console=plain'] : [task, '--console=plain']
  const child = spawn(command, args, { cwd: projectDir, env: androidBuildEnv(), stdio: 'inherit' })
  child.on('error', error => { console.error(error); process.exitCode = 1 })
  child.on('exit', code => { process.exitCode = code ?? 1 })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
