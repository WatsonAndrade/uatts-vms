import { app, BrowserWindow, ipcMain, type WebContents } from 'electron'
import { autoUpdater } from 'electron-updater'
import path from 'node:path'
import { nativeCamera, startAlarms, stopAlarms } from './alarms'
import { changeSetting, readSettings } from './cameraSettings'
import { openCapturesFolder, saveCapture } from './captures'
import { saveClip } from './clip'
import { discoverAll } from './discovery'
import { DVRIP_PORT, type PresetAction } from './dvrip'
import { addStream, ensureGo2rtc, openMp4, removeStream, removeStreams, stopGo2rtc, webrtcAnswer } from './go2rtc'
import { type History, createHistory, keepRecording } from './history'
import { connectNative, disconnectNative, isNativeOnly, nativeStreamUri } from './native'
import { listAdapters } from './network'
import { goToPosition, type Preset, removePosition, savePosition } from './presets'
import { connectWithRecovery } from './reconnect'
import {
  assertCanSavePresets,
  findPlayerBySerial,
  getPlayerPresets,
  getSavedPassword,
  getSavedPlayer,
  getSavedSerial,
  listPlayers,
  removePlayer,
  savePlayer,
  setPlayerAlias,
  setPlayerDevice,
  setPlayerHost,
  setPlayerPresets,
  setPlayerProfile,
  setPlayerSize,
} from './store'
import {
  type CameraInfo,
  connectCamera,
  disconnectCamera,
  getPlayableUri,
  goToPtzPreset,
  ptzMove,
  ptzStop,
  removePtzPreset,
  savePtzPreset,
} from './onvif'
import { MAX_NUDGE_MS, endNudges, forgetPtz, hasNudges, nudgePtz, queuePtz, sendPtz } from './ptz'
import { keepInTray, showWindow } from './tray'
import { createUpdates } from './updates'
import { findDeviceByHost, findHostBySerial, listNearby } from './xmeye'

const streamName = (id: string, token: string) => `cam_${id}_${token}`.replace(/[^A-Za-z0-9]/g, '_')

async function startWebrtc(id: string, token: string, offerSdp: string): Promise<string> {
  if (typeof offerSdp !== 'string' || offerSdp.length > 100_000) throw new Error('Oferta SDP inválida')
  await ensureGo2rtc()
  const name = streamName(id, token)
  await addStream(name, isNativeOnly(id) ? nativeStreamUri(id, token) : await getPlayableUri(id, token))
  return webrtcAnswer(name, offerSdp)
}

interface Recording {
  history: History
  /** null = pausada. */
  stop: AbortController | null
}

const recordings = new Map<string, Recording>()

function pauseHistory(id: string): void {
  const recording = recordings.get(id)
  recording?.stop?.abort()
  if (recording) recording.stop = null
}

function recordHistory(id: string, token: string, sender: WebContents): void {
  pauseHistory(id)
  const history =
    recordings.get(id)?.history ??
    createHistory((state) => {
      if (recordings.has(id) && !sender.isDestroyed()) sender.send('history:state', id, state)
    })
  const stop = new AbortController()
  recordings.set(id, { history, stop })
  void keepRecording(history, (signal) => openMp4(streamName(id, token), signal), stop.signal)
}

function forgetHistory(id: string): void {
  pauseHistory(id)
  recordings.delete(id)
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

interface Login {
  host: string
  port: number
  user: string
  pass: string
}

async function login(id: string, { host, port, user, pass }: Login, isCurrent: () => boolean): Promise<CameraInfo> {
  if (port === DVRIP_PORT) {
    const info = await connectNative(id, host, user, pass, isCurrent)
    disconnectCamera(id)
    return info
  }
  const info = await connectCamera(id, host, port, user, pass, isCurrent)
  disconnectNative(id)
  return info
}

// Algumas câmeras iCSee vêm com o ONVIF desligado e só atendem pelo protocolo nativo.
// Só no login manual: uma câmera ainda ligando também recusa o ONVIF por alguns segundos.
async function loginWithFallback(id: string, target: Login, isCurrent: () => boolean): Promise<CameraInfo> {
  try {
    return await login(id, target, isCurrent)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ECONNREFUSED' || target.port === DVRIP_PORT) throw error
    return login(id, { ...target, port: DVRIP_PORT }, isCurrent)
  }
}

function sendIdentity(id: string, page: WebContents): void {
  const identity = getSavedPlayer(id)?.identity
  if (identity && !page.isDestroyed()) page.send('camera:identity', id, identity)
}

async function rememberDevice(id: string, host: string, page: WebContents): Promise<void> {
  const device = await findDeviceByHost(host)
  if (!device) return
  setPlayerDevice(id, host, device)
  sendIdentity(id, page)
}

const presetCamera = (id: string, token: string) => ({
  isNativeReady: () => isNativeOnly(id) || nativeCamera(id).isReady(),
  hasOnvif: () => !isNativeOnly(id),
  native: async (action: PresetAction, slot: number) => nativeCamera(id).preset(action, slot),
  onvif: {
    save: () => savePtzPreset(id, token),
    goTo: (preset: string) => goToPtzPreset(id, token, preset),
    remove: (preset: string) => removePtzPreset(id, token, preset),
  },
})

const presetStore = (id: string) => ({
  read: () => getPlayerPresets(id),
  write: (presets: Preset[]) => setPlayerPresets(id, presets),
})

let isQuitting = false

function movePtz(id: string, token: string, x: number, y: number, zoom: number): Promise<void> {
  const native = async () => nativeCamera(id).ptz(x, y, zoom)
  return sendPtz(id, 'move', isNativeOnly(id) ? native : () => ptzMove(id, token, x, y, zoom), native)
}

function stopPtz(id: string, token: string): Promise<void> {
  const native = async () => nativeCamera(id).ptz(0, 0, 0)
  return sendPtz(id, 'stop', isNativeOnly(id) ? native : () => ptzStop(id, token), native)
}

const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000

function startUpdates(): void {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.disableWebInstaller = true
  const updates = createUpdates(autoUpdater, app.getVersion(), (state) =>
    BrowserWindow.getAllWindows().forEach((win) => win.webContents.send('update:state', state)),
  )
  ipcMain.handle('update:state', () => (app.isPackaged ? updates.state() : null))
  ipcMain.handle('update:check', () => updates.check())
  ipcMain.handle('update:install', () => updates.install())
  if (!app.isPackaged) return
  void updates.check()
  setInterval(updates.check, UPDATE_CHECK_MS)
}

// Mesma altura e cor da barra do topo em src/styles.css.
const TITLE_BAR = { color: '#12151c', symbolColor: '#8a93a6', height: 47 }

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0b0d12',
    titleBarStyle: 'hidden',
    titleBarOverlay: TITLE_BAR,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Minimizado ou na bandeja, o Chromium atrasaria a captura de rostos.
      backgroundThrottling: false,
    },
  })

  // Ao recarregar, a tela não avisa que saiu, e a gravação antiga ficaria rodando sozinha.
  win.webContents.on('did-start-loading', () => [...recordings.keys()].forEach(forgetHistory))

  keepInTray(win, () => isQuitting)

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) win.loadURL(devUrl)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

function registerIpc(): void {
  ipcMain.handle('network:adapters', () => listAdapters())
  ipcMain.handle('camera:discover', async (_e, adapterAddress?: string) => {
    const found = await discoverAll(adapterAddress ? String(adapterAddress) : undefined)
    return found.map((camera) => ({ ...camera, playerId: findPlayerBySerial(camera.serial) }))
  })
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
        (target) =>
          loginWithFallback(id, { host: target, port: Number(port), user: String(user), pass: password }, isCurrent),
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
      sendIdentity(id, e.sender)
      stopAlarms(id) // uma escuta recusada antes não tentaria de novo
      startAlarms(id, { host: info.host, user: String(user), pass: password }, e.sender)
      await removeStreams(streamName(id, '')) // o go2rtc ainda aponta para o endereço antigo
      // Mesmo com série salva: a câmera pode ter sido trocada por outra no mesmo IP.
      void rememberDevice(id, info.host, e.sender).catch(() => undefined)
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
      (target) => login(id, { host: target, port: saved.port, user: saved.user, pass: password }, isCurrent),
      findHostBySerial,
    )
    if (info.host !== saved.host) setPlayerHost(id, info.host)
    startAlarms(id, { host: info.host, user: saved.user, pass: password }, e.sender)
    await removeStreams(streamName(id, ''))
    // Mesmo com série salva: o IP pode ter passado a outra câmera.
    void rememberDevice(id, info.host, e.sender).catch(() => undefined)
    return info
  })
  ipcMain.handle('camera:nearby', () => listNearby())
  ipcMain.handle('players:list', () => listPlayers())
  ipcMain.handle('players:setProfile', (_e, id: string, token: string) =>
    setPlayerProfile(String(id), String(token)),
  )
  ipcMain.handle('players:rename', (_e, id: string, alias: string) => {
    setPlayerAlias(String(id), String(alias))
    return getSavedPlayer(String(id))?.identity
  })
  ipcMain.handle('players:setSize', (_e, id: string, width: number, height: number) =>
    setPlayerSize(String(id), Number(width), Number(height)),
  )
  ipcMain.handle('players:remove', async (_e, id: string) => {
    startTurn(String(id))
    removePlayer(String(id))
    await endNudges(String(id)) // antes de fechar a conexão, que leva o "parar"
    stopAlarms(String(id))
    forgetPtz(String(id))
  })
  ipcMain.handle('camera:disconnect', async (_e, id: string, tokens: string[] = []) => {
    startTurn(String(id))
    for (const token of tokens) await removeStream(streamName(String(id), String(token)))
    // Sem espera daqui em diante: um toque novo perderia a conexão antes do "parar".
    await endNudges(String(id))
    stopAlarms(String(id))
    forgetPtz(String(id))
    disconnectCamera(String(id))
    disconnectNative(String(id))
  })
  ipcMain.handle('stream:webrtc', (_e, id: string, token: string, offerSdp: string) =>
    startWebrtc(String(id), String(token), offerSdp),
  )
  ipcMain.handle('ptz:move', (_e, id: string, token: string, x: number, y: number, zoom: number) =>
    movePtz(String(id), String(token), Number(x), Number(y), Number(zoom)),
  )
  ipcMain.handle('ptz:stop', (_e, id: string, token: string) => stopPtz(String(id), String(token)))
  ipcMain.handle('ptz:nudge', (_e, id: string, token: string, x: number, y: number, ms: number) => {
    if (!(Number(ms) > 0 && Number(ms) <= MAX_NUDGE_MS)) throw new Error('Movimento inválido')
    if (isQuitting) return
    return nudgePtz(
      String(id),
      Number(ms),
      () => movePtz(String(id), String(token), Number(x), Number(y), 0),
      () => stopPtz(String(id), String(token)),
    )
  })
  ipcMain.handle('presets:list', (_e, id: string) => getPlayerPresets(String(id)))
  // O "parar" de um toque do app, chegando depois, interromperia a ida até a posição.
  ipcMain.handle('presets:save', async (_e, id: string, token: string, name: string) => {
    await endNudges(String(id))
    return queuePtz(String(id), () => {
      assertCanSavePresets(String(id))
      return savePosition(presetCamera(String(id), String(token)), presetStore(String(id)), String(name))
    })
  })
  ipcMain.handle('presets:goTo', async (_e, id: string, token: string, preset: string) => {
    await endNudges(String(id))
    return queuePtz(String(id), () =>
      goToPosition(presetCamera(String(id), String(token)), presetStore(String(id)), String(preset)),
    )
  })
  ipcMain.handle('presets:remove', (_e, id: string, token: string, preset: string) =>
    queuePtz(String(id), () =>
      removePosition(presetCamera(String(id), String(token)), presetStore(String(id)), String(preset)),
    ),
  )
  ipcMain.handle('settings:read', async (_e, id: string) => readSettings(nativeCamera(String(id)).config))
  ipcMain.handle('settings:change', async (_e, id: string, key: string, value: string) =>
    changeSetting(nativeCamera(String(id)).config, String(key), String(value)),
  )
  ipcMain.handle('history:record', (e, id: string, token: string) =>
    recordHistory(String(id), String(token), e.sender),
  )
  ipcMain.handle('history:pause', (_e, id: string) => pauseHistory(String(id)))
  ipcMain.handle('history:forget', (_e, id: string) => forgetHistory(String(id)))
  ipcMain.handle('history:hold', (_e, id: string, isHeld: boolean) =>
    recordings.get(String(id))?.history.hold(isHeld === true),
  )
  ipcMain.handle('history:segment', (_e, id: string, segment: number) =>
    recordings.get(String(id))?.history.read(Number(segment)) ?? null,
  )
  ipcMain.handle('clip:save', (e, id: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) throw new Error('Janela não encontrada')
    return saveClip(win, recordings.get(String(id))?.history.takes() ?? [])
  })
  ipcMain.handle('capture:save', (_e, name: unknown, jpeg: unknown) => saveCapture(name, jpeg))
  ipcMain.handle('capture:openFolder', () => openCapturesFolder())
}

// Fixa: sem isto a pasta seguiria o nome do app e os players salvos se perderiam.
app.setPath('userData', path.join(app.getPath('appData'), 'UattsVMS'))

// Duas cópias abertas disputariam o go2rtc e o arquivo de câmeras.
if (!app.requestSingleInstanceLock()) app.exit()

app.on('second-instance', () => {
  const [win] = BrowserWindow.getAllWindows()
  if (win) showWindow(win)
})

app.whenReady().then(() => {
  registerIpc()
  startUpdates()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', (event) => {
  isQuitting = true
  if (!hasNudges()) {
    stopGo2rtc()
    return
  }
  event.preventDefault()
  void endNudges().finally(() => app.quit())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
