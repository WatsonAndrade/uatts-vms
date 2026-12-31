// Instala o app, atualiza pelo botão e desinstala. Feito para o GitHub Actions: no seu PC, mexeria na instalação real.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const DEBUG_PORT = 9223
const UPDATE_PORT = 9224
const NEW_VERSION = '99.0.0'
const TIMEOUT_MS = 120_000

if (!process.env.CI) throw new Error('Este teste só roda no GitHub Actions')

const target = path.join(process.env.RUNNER_TEMP, 'uatts-vms')
const exe = path.join(target, 'Uatts VMS.exe')
const players = path.join(process.env.APPDATA, 'UattsVMS', 'players.json')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(what, check) {
  const deadline = Date.now() + TIMEOUT_MS
  while (Date.now() < deadline) {
    const value = await check()
    if (value) {
      console.log(`ok: ${what}`)
      return value
    }
    await sleep(500)
  }
  throw new Error(`Tempo esgotado: ${what}`)
}

const powershell = (command) => execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8' }).trim()
const installedVersion = () => {
  try {
    return fs.existsSync(exe) ? powershell(`(Get-Item '${exe}').VersionInfo.ProductVersion`) : ''
  } catch {
    return '' // o instalador está trocando o arquivo
  }
}
const isRunning = (name) => powershell(`@(Get-Process '${name}' -ErrorAction SilentlyContinue).Count`) !== '0'

function run(file, args) {
  // O NSIS exige /D= e _?= por último e sem aspas.
  const { status } = spawnSync(file, args, { windowsVerbatimArguments: true })
  assert.equal(status, 0, `${path.basename(file)} terminou com código ${status}`)
}

function serveUpdate() {
  const server = http.createServer((req, res) => {
    const file = path.join('release-teste', path.basename(new URL(req.url, 'http://localhost').pathname))
    if (!fs.existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Length': fs.statSync(file).size })
    fs.createReadStream(file).pipe(res)
  })
  server.listen(UPDATE_PORT, '127.0.0.1')
  return server
}

async function openPage() {
  const page = await until('janela aberta', async () => {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json()
      return targets.find((t) => t.type === 'page' && t.title === 'Uatts VMS')
    } catch {
      return null
    }
  })
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })
  return (expression) =>
    new Promise((resolve) => {
      socket.onmessage = ({ data }) => resolve(JSON.parse(data).result?.result?.value)
      socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression } }))
    })
}

const [installer] = fs.readdirSync('release').filter((name) => name.endsWith('-instalador.exe'))
run(path.resolve('release', installer), ['/S', `/D=${target}`])
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
assert.ok(installedVersion().startsWith(version), `versão instalada: ${installedVersion()}`)
for (const tool of ['go2rtc.exe', 'ffmpeg.exe']) {
  assert.ok(fs.existsSync(path.join(target, 'resources', 'bin', tool)), `faltou ${tool} no instalador`)
}

fs.mkdirSync(path.dirname(players), { recursive: true })
fs.writeFileSync(players, '{"players":[]}')
fs.writeFileSync(
  path.join(target, 'resources', 'app-update.yml'),
  `provider: generic\nurl: http://127.0.0.1:${UPDATE_PORT}\nupdaterCacheDirName: uatts-vms-updater\n`,
)
const server = serveUpdate()

spawn(exe, [`--remote-debugging-port=${DEBUG_PORT}`], { detached: true, stdio: 'ignore' }).unref()
const evaluate = await openPage()
await until('botão de atualização', () => evaluate(`document.querySelector('.tool.update')?.innerText.includes('${NEW_VERSION}')`))
await evaluate(`document.querySelector('.tool.update').click()`)
await until('versão nova instalada', () => installedVersion().startsWith(NEW_VERSION))
await until('app reaberto', () => isRunning('Uatts VMS'))
assert.ok(fs.existsSync(players), 'a atualização apagou as câmeras salvas')
server.close()

await sleep(5000)
powershell(`Get-Process 'Uatts VMS' | ForEach-Object { $_.CloseMainWindow() } | Out-Null`)
await sleep(2000)
assert.ok(isRunning('Uatts VMS'), 'fechar a janela encerrou o app em vez de deixá-lo na bandeja')
powershell(`Stop-Process -Name 'Uatts VMS' -Force -ErrorAction SilentlyContinue; exit 0`)
await until('app fechado', () => !isRunning('Uatts VMS'))
run(path.join(target, 'Uninstall Uatts VMS.exe'), ['/S', `_?=${target}`])
assert.ok(!fs.existsSync(exe), 'o app continuou instalado')
assert.ok(fs.existsSync(players), 'desinstalar apagou as câmeras salvas')
console.log('ok: desinstalado, câmeras salvas mantidas')
process.exit()
