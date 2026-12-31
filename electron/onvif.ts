import { Cam, Discovery } from 'onvif'

export interface FoundCamera {
  host: string
  port: number
}

export interface CameraInfo {
  id: string
  host: string
  port: number
  manufacturer: string
  model: string
  profiles: { token: string; name: string }[]
}

const sessions = new Map<string, Cam>()
const credentials = new Map<string, { user: string; pass: string }>()

const HOST_RE = /^[a-zA-Z0-9.\-]{1,253}$/

export const isHost = (value: string): boolean => HOST_RE.test(value)

function assertHostPort(host: string, port: number): void {
  if (!isHost(host)) throw new Error('Host inválido')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta inválida')
}

function clamp(value: number): number {
  return Math.max(-1, Math.min(1, Number.isFinite(value) ? value : 0))
}

function cameraId(host: string, port: number): string {
  return `${host}:${port}`
}

function promisify<T>(run: (cb: (err: Error | null, result: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => run((err, result) => (err ? reject(err) : resolve(result))))
}

function getSession(id: string): Cam {
  const cam = sessions.get(id)
  if (!cam) throw new Error('Câmera não conectada')
  return cam
}

function probeOnce(device: string | undefined, timeoutMs: number): Promise<FoundCamera[]> {
  return new Promise((resolve, reject) => {
    Discovery.probe({ timeout: timeoutMs, resolve: true, device }, (err, cams) => {
      if (err && !cams) return reject(err)
      const unique = new Map<string, FoundCamera>()
      for (const cam of cams ?? []) {
        const port = Number(cam.port) || 80
        unique.set(cameraId(cam.hostname, port), { host: cam.hostname, port })
      }
      resolve([...unique.values()])
    })
  })
}

export async function discoverOnvif(device?: string, timeoutMs = 4000): Promise<FoundCamera[]> {
  try {
    return await probeOnce(device, timeoutMs)
  } catch {
    return device ? probeOnce(undefined, timeoutMs) : []
  }
}

const SESSION_RE = /^[A-Za-z0-9-]{1,64}$/

export function isSessionId(value: string): boolean {
  return SESSION_RE.test(value)
}

export async function connectCamera(
  sessionId: string,
  host: string,
  port: number,
  username: string,
  password: string,
  isCurrent: () => boolean,
): Promise<CameraInfo> {
  if (!isSessionId(sessionId)) throw new Error('Sessão inválida')
  assertHostPort(host, port)
  const cam = await new Promise<Cam>((resolve, reject) => {
    const instance: Cam = new Cam({ hostname: host, port, username, password, timeout: 8000 }, function (err) {
      if (err) return reject(err)
      resolve(instance)
    })
  })
  const info = await promisify<{ manufacturer: string; model: string }>((cb) =>
    cam.getDeviceInformation(cb),
  )
  if (!isCurrent()) throw new Error('Conexão substituída por outra mais recente')
  const id = sessionId
  forgetStreamUris(id) // a sessão nova pode ter outro IP ou outra senha
  sessions.set(id, cam)
  credentials.set(id, { user: username, pass: password })
  return {
    id,
    host,
    port,
    manufacturer: info.manufacturer,
    model: info.model,
    profiles: (cam.profiles ?? []).map((p) => ({ token: p.$.token, name: p.name })),
  }
}

// Podem conter a senha da câmera: não saem do processo main.
const streamUris = new Map<string, string>()

function forgetStreamUris(id: string): void {
  for (const key of streamUris.keys()) {
    if (key.startsWith(`${id}|`)) streamUris.delete(key)
  }
}

async function fetchStreamUri(id: string, profileToken: string): Promise<string> {
  const cam = getSession(id)
  const { uri } = await promisify<{ uri: string }>((cb) => cam.getStreamUri({ protocol: 'RTSP', profileToken }, cb))
  return uri
}

export async function getPlayableUri(id: string, profileToken: string): Promise<string> {
  const key = `${id}|${profileToken}`
  const uri = streamUris.get(key) ?? (await fetchStreamUri(id, profileToken))
  streamUris.set(key, uri)
  const creds = credentials.get(id)
  try {
    const url = new URL(uri)
    if (!url.username && creds) {
      url.username = creds.user
      url.password = creds.pass
      return url.toString()
    }
  } catch {
    // formato próprio da XMEye, que já traz as credenciais
  }
  return uri
}

export async function ptzMove(
  id: string,
  profileToken: string,
  x: number,
  y: number,
  zoom: number,
): Promise<void> {
  const cam = getSession(id)
  await promisify((cb) => cam.continuousMove({ x: clamp(x), y: clamp(y), zoom: clamp(zoom), profileToken }, cb))
}

export async function ptzStop(id: string, profileToken: string): Promise<void> {
  const cam = getSession(id)
  await promisify((cb) => cam.stop({ panTilt: true, zoom: true, profileToken }, cb))
}

// O nome vai gerado porque a biblioteca o coloca no XML sem escapar.
export async function savePtzPreset(id: string, profileToken: string): Promise<string> {
  const cam = getSession(id)
  const presetName = `uatts-${Date.now()}`
  await promisify((cb) => cam.setPreset({ profileToken, presetName }, cb))
  const presets = await promisify<Record<string, string | number>>((cb) => cam.getPresets({ profileToken }, cb))
  const token = presets[presetName]
  if (token === undefined) throw new Error('A câmera não salvou a posição')
  return String(token)
}

export async function goToPtzPreset(id: string, profileToken: string, preset: string): Promise<void> {
  const cam = getSession(id)
  await promisify((cb) => cam.gotoPreset({ profileToken, preset }, cb))
}

export async function removePtzPreset(id: string, profileToken: string, presetToken: string): Promise<void> {
  const cam = getSession(id)
  await promisify((cb) => cam.removePreset({ profileToken, presetToken }, cb))
}

export function disconnectCamera(id: string): void {
  sessions.delete(id)
  credentials.delete(id)
  forgetStreamUris(id)
}
