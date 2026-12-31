import { createHash } from 'node:crypto'
import net from 'node:net'

// DVRIP, o protocolo nativo das câmeras iCSee/XMEye.
// Formato das mensagens: github.com/dbuezas/icsee-ptz (MIT).

export type AlarmStatus =
  | 'listening'
  | 'disabled'
  | 'refused'
  | 'encrypted'
  | 'unsupported'
  | 'offline'

export interface AlarmState {
  status: AlarmStatus
  /** Já avisou algum movimento; antes disso não dá para confiar no alarme. */
  proven: boolean
  motion: boolean
  person: boolean
}

export interface AlarmTarget {
  host: string
  port: number
  user: string
  pass: string
}

interface Timing {
  /** Tempo extra de movimento após o fim do aviso, para achar um rosto. */
  holdMs: number
  retryMs: number
}

export type Json = Record<string, unknown>

export type PresetAction = 'SetPreset' | 'GotoPreset' | 'ClearPreset'

export interface CameraConfig {
  /** null = a câmera não tem este ajuste. */
  read: (name: string) => Promise<Json | null>
  ability: (name: string) => Promise<Json | null>
  write: (name: string, value: Json) => Promise<void>
}

export interface AlarmListener {
  stop: () => void
  isReady: () => boolean
  /** Velocidades de -1 a 1; tudo zero para o movimento. */
  ptz: (x: number, y: number, zoom: number) => Promise<void>
  preset: (action: PresetAction, slot: number) => Promise<void>
  config: CameraConfig
}

export const DVRIP_PORT = 34567

export const OFFLINE: AlarmState = { status: 'offline', proven: false, motion: false, person: false }

const HEADER_BYTES = 20
const MAX_BODY_BYTES = 1024 * 1024
const REPLY_TIMEOUT_MS = 10_000
const DEFAULT_KEEPALIVE_S = 20
const MIN_KEEPALIVE_S = 10
const MAX_KEEPALIVE_S = 60
const DEFAULT_TIMING: Timing = { holdMs: 5000, retryMs: 30_000 }
// Se o aviso de fim se perder, o movimento não pode ficar aceso para sempre.
const LOST_STOP_MS = 60_000

const MSG = {
  login: 1000,
  keepAlive: 1006,
  systemInfo: 1020,
  configSet: 1040,
  configGet: 1042,
  abilityGet: 1360,
  ptz: 1400,
  alarmSubscribe: 1500,
  alarmEvent: 1504,
}
const RET_OK = new Set([100, 515])
const RET_NEEDS_REBOOT = 603
const RET_LOGIN_BUSY = 105
// O mesmo campo diz se é para começar ou parar de mover.
const PTZ_START = 65535
const PTZ_STOP = -1
const PTZ_MAX_STEP = 8
const PRESET_STEP = 5
const MOTION_CONFIG = 'Detect.MotionDetect'

const MOTION_RE = /motion|human|face|car/i
const PERSON_RE = /human|face/i

const HASH_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

export function sofiaHash(password: string): string {
  const md5 = createHash('md5').update(password, 'utf8').digest()
  return Array.from({ length: 8 }, (_, i) => HASH_CHARS[(md5[i * 2] + md5[i * 2 + 1]) % 62]).join('')
}

// Tentar de novo não resolve, e senha errada repetida bloqueia o usuário.
class FinalError extends Error {
  constructor(readonly status: AlarmStatus, readonly code?: number) {
    super(status)
  }
}

function parseBody(body: Buffer): Json {
  try {
    const value: unknown = JSON.parse(body.toString('utf8').replace(/[\0\s]+$/, ''))
    return typeof value === 'object' && value !== null ? (value as Json) : {}
  } catch {
    return {}
  }
}

function ptzDirection(x: number, y: number, zoom: number): string {
  if (zoom > 0) return 'ZoomTile'
  if (zoom < 0) return 'ZoomWide'
  const horizontal = x < 0 ? 'Left' : x > 0 ? 'Right' : ''
  const vertical = y > 0 ? 'Up' : y < 0 ? 'Down' : ''
  return horizontal || vertical ? `Direction${horizontal}${vertical}` : ''
}

class Connection {
  private buffer = Buffer.alloc(0)
  private session = 0
  private sequence = 0
  private readonly replies = new Map<number, (body: Json) => void>()
  private configQueue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly socket: net.Socket,
    private readonly onEvent: (body: Json) => void,
  ) {
    socket.on('data', (chunk) => this.read(chunk))
  }

  private read(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.buffer.length >= HEADER_BYTES) {
      const size = this.buffer.readUInt32LE(16)
      if (this.buffer[0] !== 0xff || size > MAX_BODY_BYTES) {
        this.socket.destroy(new Error('Resposta DVRIP inválida'))
        return
      }
      if (this.buffer.length < HEADER_BYTES + size) return
      const id = this.buffer.readUInt16LE(14)
      const body = parseBody(this.buffer.subarray(HEADER_BYTES, HEADER_BYTES + size))
      this.buffer = this.buffer.subarray(HEADER_BYTES + size)
      if (id === MSG.alarmEvent) this.onEvent(body)
      else this.replies.get(id)?.(body)
    }
  }

  // A resposta de cada mensagem tem o id seguinte ao dela.
  request(id: number, data: Json): Promise<Json> {
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer)
        this.socket.off('close', onClose)
        if (this.replies.get(id + 1) === onReply) this.replies.delete(id + 1)
      }
      const onClose = () => {
        done()
        reject(new Error('Conexão DVRIP encerrada'))
      }
      const timer = setTimeout(() => {
        done()
        reject(new Error('Câmera não respondeu ao DVRIP'))
      }, REPLY_TIMEOUT_MS)
      this.socket.once('close', onClose)
      const onReply = (body: Json) => {
        done()
        resolve(body)
      }
      this.replies.set(id + 1, onReply)
      const sessionId = `0x${this.session.toString(16).padStart(8, '0')}`
      const body = Buffer.from(`${JSON.stringify({ ...data, SessionID: sessionId })}\n\0`)
      const header = Buffer.alloc(HEADER_BYTES)
      header.writeUInt8(0xff, 0)
      header.writeUInt32LE(this.session, 4)
      header.writeUInt32LE(this.sequence++, 8)
      header.writeUInt16LE(id, 14)
      header.writeUInt32LE(body.length, 16)
      this.socket.write(Buffer.concat([header, body]))
    })
  }

  async login(user: string, pass: string): Promise<{ keepAliveMs: number; channels: number }> {
    const reply = await this.request(MSG.login, {
      EncryptType: 'MD5',
      LoginType: 'DVRIP-Web',
      PassWord: sofiaHash(pass),
      UserName: user,
    })
    if (reply.Ret === RET_LOGIN_BUSY) throw new Error('Câmera ocupada com outro login')
    if (!RET_OK.has(Number(reply.Ret))) throw new FinalError('refused', Number(reply.Ret))
    this.session = Number(reply.SessionID) || 0
    const seconds = Number(reply.AliveInterval) || DEFAULT_KEEPALIVE_S
    return {
      keepAliveMs: Math.min(MAX_KEEPALIVE_S, Math.max(MIN_KEEPALIVE_S, seconds)) * 1000,
      channels: Number(reply.ChannelNum) || 1,
    }
  }

  async isMotionEnabled(): Promise<boolean> {
    const reply = await this.configRequest(MSG.configGet, { Name: MOTION_CONFIG })
    // Firmware novo aceita o login, mas responde vazio até a comunicação ser criptografada.
    if (Object.keys(reply).length === 0) throw new FinalError('encrypted')
    const channels = reply[MOTION_CONFIG]
    return !(Array.isArray(channels) && channels[0]?.Enable === false)
  }

  // Um de cada vez: a resposta não diz a qual pedido pertence.
  private configRequest(id: number, data: Json): Promise<Json> {
    const reply = this.configQueue.then(() => this.request(id, data)).catch((error: unknown) => {
      this.socket.destroy() // uma resposta atrasada seria lida como a do próximo pedido
      throw error
    })
    this.configQueue = reply.catch(() => undefined)
    return reply
  }

  async readConfig(id: number, name: string): Promise<Json | null> {
    const reply = await this.configRequest(id, { Name: name })
    // Um ajuste recusado, por exemplo por falta de permissão, não pode esconder os outros.
    if (!RET_OK.has(Number(reply.Ret))) return null
    const value = reply[name]
    // O que a câmera não tem vem como [null]; o que é por canal vem em lista.
    const first = Array.isArray(value) ? value[0] : value
    return typeof first === 'object' && first !== null ? (value as Json) : null
  }

  async writeConfig(name: string, value: Json): Promise<void> {
    const reply = await this.configRequest(MSG.configSet, { Name: name, [name]: value })
    const ret = Number(reply.Ret)
    if (ret === RET_NEEDS_REBOOT) throw new Error('Ajuste salvo, mas só vale depois de reiniciar a câmera')
    if (!RET_OK.has(ret)) throw new Error('A câmera recusou o ajuste')
  }

  async ptz(x: number, y: number, zoom: number): Promise<void> {
    const direction = ptzDirection(x, y, zoom)
    const speed = direction ? Math.max(...[x, y, zoom].map((v) => Math.abs(v) || 0)) : 0
    const step = Math.min(PTZ_MAX_STEP, Math.max(1, Math.round(speed * PTZ_MAX_STEP)))
    // Para parar, a direção é ignorada.
    await this.ptzCommand(direction || 'DirectionUp', direction ? PTZ_START : PTZ_STOP, step)
  }

  async ptzCommand(command: string, preset: number, step: number): Promise<void> {
    const reply = await this.request(MSG.ptz, {
      Name: 'OPPTZControl',
      OPPTZControl: {
        Command: command,
        Parameter: {
          AUX: { Number: 0, Status: 'On' },
          Channel: 0,
          MenuOpts: 'Enter',
          Pattern: 'Start',
          Preset: preset,
          Step: step,
          Tour: 0,
        },
      },
    })
    if (!RET_OK.has(Number(reply.Ret))) throw new Error('Câmera recusou o PTZ nativo')
  }

  async subscribe(): Promise<void> {
    const reply = await this.request(MSG.alarmSubscribe, { Name: '' })
    if (!RET_OK.has(Number(reply.Ret))) throw new FinalError('unsupported')
  }
}

function openSocket({ host, port }: AlarmTarget): net.Socket {
  const socket = net.connect({ host, port })
  socket.setTimeout(REPLY_TIMEOUT_MS, () => socket.connecting && socket.destroy(new Error('Network timeout')))
  return socket
}

function untilConnected(socket: net.Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once('connect', resolve)
    socket.once('error', reject)
    socket.once('close', () => reject(new Error('Câmera não atendeu na porta DVRIP')))
  })
}

function explainLogin(error: unknown): unknown {
  if (!(error instanceof FinalError)) return error
  if (error.status === 'encrypted') {
    return new Error('O firmware desta câmera exige comunicação criptografada, que o app ainda não suporta')
  }
  // O código separa senha errada de usuário bloqueado.
  return new Error(`Usuário ou senha recusados pela câmera (código ${error.code})`)
}

/** Confere o login e fecha a conexão. */
export async function identify(target: AlarmTarget): Promise<{ channels: number; model: string }> {
  const socket = openSocket(target)
  socket.on('error', () => undefined) // todo erro também emite 'close'
  try {
    const connection = new Connection(socket, () => undefined)
    await untilConnected(socket)
    const { channels } = await connection.login(target.user, target.pass)
    await connection.isMotionEnabled() // detecta o firmware que só fala criptografado
    const system = await connection.readConfig(MSG.systemInfo, 'SystemInfo').catch(() => null)
    return { channels, model: typeof system?.HardWare === 'string' ? system.HardWare : '' }
  } catch (error) {
    throw explainLogin(error)
  } finally {
    socket.destroy()
  }
}

export function listenAlarms(
  target: AlarmTarget,
  onState: (state: AlarmState) => void,
  timing: Timing = DEFAULT_TIMING,
): AlarmListener {
  let stopped = false
  let state = OFFLINE
  let socket: net.Socket | null = null
  let ready: Connection | null = null
  let retryTimer: NodeJS.Timeout | undefined
  let keepAliveTimer: NodeJS.Timeout | undefined
  let clearTimer: NodeJS.Timeout | undefined
  const active = new Set<string>()

  const update = (patch: Partial<AlarmState>) => {
    if (stopped) return
    state = { ...state, ...patch }
    onState(state)
  }

  const clearMotion = () => {
    active.clear()
    update({ motion: false, person: false })
  }

  const onEvent = (body: Json) => {
    const info = body.AlarmInfo as Json | undefined
    const name = typeof info?.Event === 'string' ? info.Event : ''
    if (!MOTION_RE.test(name)) return
    if (info?.Status === 'Start') active.add(name)
    else active.delete(name)
    clearTimeout(clearTimer)
    clearTimer = setTimeout(clearMotion, active.size > 0 ? LOST_STOP_MS : timing.holdMs)
    if (info?.Status === 'Start') {
      update({ proven: true, motion: true, person: state.person || PERSON_RE.test(name) })
    }
  }

  const run = async (current: net.Socket) => {
    const connection = new Connection(current, onEvent)
    await untilConnected(current)
    const { keepAliveMs, channels } = await connection.login(target.user, target.pass)
    // Num gravador não dá para saber qual canal este player mostra.
    if (channels > 1) throw new FinalError('unsupported')
    const isEnabled = await connection.isMotionEnabled()
    await connection.subscribe()
    ready = connection
    update({ status: isEnabled ? 'listening' : 'disabled' })
    keepAliveTimer = setInterval(() => {
      connection.request(MSG.keepAlive, { Name: 'KeepAlive' }).catch(() => current.destroy())
    }, keepAliveMs)
    await new Promise<void>((resolve) => current.once('close', () => resolve()))
  }

  const connect = async () => {
    const current = openSocket(target)
    current.on('error', () => undefined) // todo erro também emite 'close', tratado em run()
    socket = current
    let status: AlarmStatus = 'offline'
    try {
      await run(current)
    } catch (error) {
      if (error instanceof FinalError) status = error.status
    }
    ready = null
    current.destroy()
    clearInterval(keepAliveTimer)
    clearTimeout(clearTimer)
    active.clear()
    update({ status, motion: false, person: false })
    if (!stopped && status === 'offline') retryTimer = setTimeout(() => void connect(), timing.retryMs)
  }

  void connect()

  const connected = (): Connection => {
    if (state.status === 'unsupported') throw new Error('Movimento e ajustes não disponíveis nesta câmera pelo app')
    if (!ready) throw new Error('Conexão nativa com a câmera indisponível. Tente de novo em instantes.')
    return ready
  }

  return {
    stop: () => {
      stopped = true
      clearTimeout(retryTimer)
      clearTimeout(clearTimer)
      socket?.destroy()
    },
    isReady: () => ready !== null,
    ptz: async (x, y, zoom) => connected().ptz(x, y, zoom),
    preset: async (action, slot) => connected().ptzCommand(action, slot, PRESET_STEP),
    config: {
      read: async (name) => connected().readConfig(MSG.configGet, name),
      ability: async (name) => connected().readConfig(MSG.abilityGet, name),
      write: async (name, value) => {
        const connection = connected()
        await connection.writeConfig(name, value)
        // Ajustes de imagem também podem ligar ou desligar a detecção.
        const isEnabled = await connection.isMotionEnabled().catch(() => null)
        if (isEnabled !== null) update({ status: isEnabled ? 'listening' : 'disabled' })
      },
    },
  }
}
