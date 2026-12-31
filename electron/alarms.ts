import type { WebContents } from 'electron'
import { type AlarmListener, type AlarmState, type AlarmTarget, DVRIP_PORT, listenAlarms, OFFLINE } from './dvrip'

interface Listener {
  target: AlarmTarget
  /** null = primeiro login ainda em andamento. */
  state: AlarmState | null
  connection: AlarmListener | null
}

const listeners = new Map<string, Listener>()

const isSameLogin = (a: AlarmTarget, b: AlarmTarget) => a.host === b.host && a.user === b.user && a.pass === b.pass

// Chamado a cada reconexão do vídeo: refazer uma escuta boa perderia avisos, e repetir um login
// recusado pode bloquear o usuário na câmera.
const shouldKeep = (state: AlarmState | null) =>
  !state || state.status === 'listening' || state.status === 'refused'

export function startAlarms(id: string, login: Omit<AlarmTarget, 'port'>, page: WebContents): void {
  const target = { ...login, port: DVRIP_PORT }
  const send = (state: AlarmState) => {
    if (!page.isDestroyed()) page.send('camera:alarm', id, state)
  }
  const previous = listeners.get(id)
  if (previous && isSameLogin(previous.target, target) && shouldKeep(previous.state)) {
    if (previous.state) send(previous.state)
    return
  }
  if (previous) {
    previous.connection?.stop()
    send(OFFLINE) // apaga o movimento da escuta anterior
  }
  const listener: Listener = { target, state: null, connection: null }
  listeners.set(id, listener)
  listener.connection = listenAlarms(target, (state) => {
    listener.state = state
    send(state)
  })
}

export function stopAlarms(id: string): void {
  listeners.get(id)?.connection?.stop()
  listeners.delete(id)
}

export async function nativePtz(id: string, x: number, y: number, zoom: number): Promise<void> {
  const connection = listeners.get(id)?.connection
  if (!connection) throw new Error('PTZ nativo indisponível')
  await connection.ptz(x, y, zoom)
}
