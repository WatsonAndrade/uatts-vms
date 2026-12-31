import { DVRIP_PORT, identify } from './dvrip'
import { type CameraInfo, isHost } from './onvif'

// Câmeras iCSee/XMEye com o ONVIF desligado: login e vídeo pelo protocolo nativo.

interface NativeSession {
  host: string
  user: string
  pass: string
}

const TOKEN_RE = /^dvrip-(\d{1,2})-([01])$/
const MAX_CHANNELS = 32
const STREAMS = ['principal', 'secundário']

const sessions = new Map<string, NativeSession>()

export const isNativeOnly = (id: string): boolean => sessions.has(id)

export async function connectNative(
  id: string,
  host: string,
  user: string,
  pass: string,
  isCurrent: () => boolean,
): Promise<CameraInfo> {
  if (!isHost(host)) throw new Error('Host inválido')
  const { channels, model } = await identify({ host, port: DVRIP_PORT, user, pass })
  if (!isCurrent()) throw new Error('Conexão substituída por outra mais recente')
  sessions.set(id, { host, user, pass })
  const count = Math.min(channels, MAX_CHANNELS)
  return {
    id,
    host,
    port: DVRIP_PORT,
    manufacturer: 'iCSee',
    model,
    profiles: Array.from({ length: count }, (_, channel) =>
      STREAMS.map((stream, subtype) => ({
        token: `dvrip-${channel}-${subtype}`,
        name: count > 1 ? `canal ${channel + 1} ${stream}` : stream,
      })),
    ).flat(),
  }
}

export function nativeStreamUri(id: string, token: string): string {
  const session = sessions.get(id)
  const match = TOKEN_RE.exec(token)
  if (!session || !match) throw new Error('Câmera não conectada')
  const login = `${encodeURIComponent(session.user)}:${encodeURIComponent(session.pass)}`
  return `dvrip://${login}@${session.host}:${DVRIP_PORT}?channel=${match[1]}&subtype=${match[2]}`
}

export function disconnectNative(id: string): void {
  sessions.delete(id)
}
