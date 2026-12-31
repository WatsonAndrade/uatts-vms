import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import { nativePtz, startAlarms, stopAlarms } from './alarms'
import { saveCapture } from './captures'
import { saveClip } from './clip'
import { discoverAll } from './discovery'
import { addStream, ensureGo2rtc, removeStream, removeStreams, stopGo2rtc, webrtcAnswer } from './go2rtc'
import { listAdapters } from './network'
import { connectWithRecovery } from './reconnect'
import {
  getSavedPassword,
  getSavedPlayer,
  getSavedSerial,
  listPlayers,
  removePlayer,
  savePlayer,
  setPlayerHost,
  setPlayerProfile,
  setPlayerSerial,
  setPlayerSize,
} from './store'
import {
  connectCamera,
  disconnectCamera,
  getPlayableUri,
  ptzMove,
  ptzStop,
} from './onvif'
import { forgetPtz, sendPtz } from './ptz'
import { findHostBySerial, findSerialByHost, listNearby } from './xmeye'

const streamName = (id: string, token: string) => `cam_${id}_${token}`.replace(/[^A-Za-z0-9]/g, '_')

async function startWebrtc(id: string, token: string, offerSdp: string): Promise<string> {
  if (typeof offerSdp !== 'string' || offerSdp.length > 100_000) throw new Error('Oferta SDP inválida')
  await ensureGo2rtc()
  const name = streamName(id, token)
  await addStream(name, await getPlayableUri(id, token))
  return webrtcAnswer(name, offerSdp)
}

const loginTurns = new Map<string, number>()

function startTurn(id: string): void {
  loginTurns.set(id, (loginTurns.get(id) ?? 0) + 1)
}

// Um login lento não pode sobrescrever a sessão depois que o usuário conectou outra ou desconectou.
function currentTurn(id: string): () => boolean {
  const turn = loginTurns.get(id)
  return () => loginTurns.get(id) === turn
}

async function rememberSerial(id: string, host: string): Promise<void> {
  const serial = await findSerialByHost(host)
  if (serial) setPlayerSerial(id, host, serial)
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0f1115',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Minimizado, o Chromium atrasaria a captura de rostos.
      backgroundThrottling: false,
    },
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) win.loadURL(devUrl)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

function registerIpc(): void {
  ipcMain.handle('network:adapters', () => listAdapters())
  ipcMain.handle('camera:discover', (_e, adapterAddress?: string) =>
    discoverAll(adapterAddress ? String(adapterAddress) : undefined),
  )
  ipcMain.handle(
    'camera:connect',
    async (e, sessionId: string, host: string, port: number, user: string, pass: string) => {
      const id = String(sessionId)
      const password = pass ? String(pass) : (getSavedPassword(id) ?? '')
      // IP diferente do salvo = outra câmera: o número de série antigo não vale mais.
      const serial = getSavedPlayer(id)?.host === String(host) ? getSavedSerial(id) : undefined
      startTurn(id)
      const isCurrent = currentTurn(id)
      const info = await connectWithRecovery(
        { host: String(host), serial },
        (target) => connectCamera(id, target, Number(port), String(user), password, isCurrent),
        findHostBySerial,
      )
      startTurn(id) // descarta reconexões automáticas iniciadas durante este login
      const chosenProfile = getSavedPlayer(id)?.profileToken
      const profile = info.profiles.find((p) => p.token === chosenProfile) ?? info.profiles[0]
      savePlayer({
        id,
        host: info.host,
        port: info.port,
        user: String(user),
        pass: password,
        profileToken: profile?.token,
        serial,
      })
      startAlarms(id, { host: info.host, user: String(user), pass: password }, e.sender)
      await removeStreams(streamName(id, '')) // o go2rtc ainda aponta para o endereço antigo
      // Mesmo com série salva: a câmera pode ter sido trocada por outra no mesmo IP.
      void rememberSerial(id, info.host).catch(() => undefined)
      return info
    },
  )
  ipcMain.handle('camera:connectSaved', async (e, sessionId: string) => {
    const id = String(sessionId)
    const saved = getSavedPlayer(id)
    const password = getSavedPassword(id)
    if (!saved || password === null) throw new Error('Senha não salva: digite novamente')
    const serial = getSavedSerial(id)
    const isCurrent = currentTurn(id)
    const info = await connectWithRecovery(
      { host: saved.host, serial },
      (target) => connectCamera(id, target, saved.port, saved.user, password, isCurrent),
      findHostBySerial,
    )
    if (info.host !== saved.host) setPlayerHost(id, info.host)
    startAlarms(id, { host: info.host, user: saved.user, pass: password }, e.sender)
    await removeStreams(streamName(id, ''))
    if (!serial) void rememberSerial(id, info.host).catch(() => undefined)
    return info
  })
  ipcMain.handle('camera:nearby', () => listNearby())
  ipcMain.handle('players:list', () => listPlayers())
  ipcMain.handle('players:setProfile', (_e, id: string, token: string) =>
    setPlayerProfile(String(id), String(token)),
  )
  ipcMain.handle('players:setSize', (_e, id: string, width: number, height: number) =>
    setPlayerSize(String(id), Number(width), Number(height)),
  )
  ipcMain.handle('players:remove', (_e, id: string) => {
    startTurn(String(id))
    stopAlarms(String(id))
    forgetPtz(String(id))
    removePlayer(String(id))
  })
  ipcMain.handle('camera:disconnect', async (_e, id: string, tokens: string[] = []) => {
    startTurn(String(id))
    stopAlarms(String(id))
    forgetPtz(String(id))
    for (const token of tokens) await removeStream(streamName(String(id), String(token)))
    disconnectCamera(String(id))
  })
  ipcMain.handle('stream:webrtc', (_e, id: string, token: string, offerSdp: string) =>
    startWebrtc(String(id), String(token), offerSdp),
  )
  ipcMain.handle('ptz:move', (_e, id: string, token: string, x: number, y: number, zoom: number) =>
    sendPtz(
      String(id),
      'move',
      () => ptzMove(String(id), String(token), Number(x), Number(y), Number(zoom)),
      () => nativePtz(String(id), Number(x), Number(y), Number(zoom)),
    ),
  )
  ipcMain.handle('ptz:stop', (_e, id: string, token: string) =>
    sendPtz(
      String(id),
      'stop',
      () => ptzStop(String(id), String(token)),
      () => nativePtz(String(id), 0, 0, 0),
    ),
  )
  ipcMain.handle('clip:save', (e, buffers: unknown, audio: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) throw new Error('Janela não encontrada')
    return saveClip(win, buffers, audio)
  })
  ipcMain.handle('capture:save', (_e, name: unknown, dataUrl: unknown) => saveCapture(name, dataUrl))
}

// Fixa: sem isto a pasta seguiria o nome do app e os players salvos se perderiam.
app.setPath('userData', path.join(app.getPath('appData'), 'UattsVMS'))

app.whenReady().then(() => {
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', stopGo2rtc)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
