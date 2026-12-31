export interface FoundCamera {
  host: string
  port: number
  onvif: boolean
  xmeye: boolean
  openPorts: number[]
  name: string
  serial: string
  reachable: boolean
  /** Player que já tem esta câmera, pelo número de série. */
  playerId?: string
}

export interface NearbyCamera {
  host: string
  name: string
}

export interface Adapter {
  name: string
  address: string
  netmask: string
  cidr: string
}

export interface CameraProfile {
  token: string
  name: string
}

export interface CameraInfo {
  id: string
  host: string
  port: number
  manufacturer: string
  model: string
  profiles: CameraProfile[]
}

export interface CameraIdentity {
  /** Nome dado pelo usuário; vazio = nenhum. */
  alias: string
  /** Nome da câmera na rede. */
  deviceName: string
  serial: string
}

export interface UpdateState {
  current: string
  /** Versão nova encontrada; vazio = nenhuma. */
  version: string
  status: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'installing'
  percent: number
  error: string
}

export interface PlayerSummary {
  id: string
  host: string
  port: number
  user: string
  profileToken: string
  width: number
  height: number
  hasPassword: boolean
  identity: CameraIdentity
}

export interface CameraAlarm {
  status: 'listening' | 'disabled' | 'refused' | 'encrypted' | 'unsupported' | 'offline'
  /** Já avisou algum movimento. */
  proven: boolean
  motion: boolean
  person: boolean
}

export interface Preset {
  token: string
  name: string
}

export interface CameraSetting {
  key: string
  value: string
  options: string[]
}

export interface HistorySegment {
  id: number
  /** Epoch ms: entre um trecho e outro pode haver uma queda. */
  startedAt: number
  seconds: number
}

export interface HistoryState {
  segments: HistorySegment[]
  hasAudio: boolean
}

export interface VmsBridge {
  rename(id: string, alias: string): Promise<CameraIdentity>
  setSize(id: string, width: number, height: number): Promise<void>
  connectSaved(sessionId: string): Promise<CameraInfo>
  nearby(): Promise<NearbyCamera[]>
  players(): Promise<PlayerSummary[]>
  setProfile(id: string, token: string): Promise<void>
  removePlayer(id: string): Promise<void>
  adapters(): Promise<Adapter[]>
  discover(adapterAddress?: string): Promise<FoundCamera[]>
  connect(sessionId: string, host: string, port: number, user: string, pass: string): Promise<CameraInfo>
  disconnect(id: string, tokens: string[]): Promise<void>
  webrtc(id: string, token: string, offerSdp: string): Promise<string>
  ptzMove(id: string, token: string, x: number, y: number, zoom: number): Promise<void>
  ptzNudge(id: string, token: string, x: number, y: number, ms: number): Promise<void>
  ptzStop(id: string, token: string): Promise<void>
  presets(id: string): Promise<Preset[]>
  savePreset(id: string, token: string, name: string): Promise<Preset[]>
  goToPreset(id: string, token: string, preset: string): Promise<void>
  removePreset(id: string, token: string, preset: string): Promise<Preset[]>
  cameraSettings(id: string): Promise<CameraSetting[]>
  /** Devolve todos os ajustes relidos da câmera. */
  changeCameraSetting(id: string, key: string, value: string): Promise<CameraSetting[]>
  recordHistory(id: string, token: string): Promise<void>
  pauseHistory(id: string): Promise<void>
  forgetHistory(id: string): Promise<void>
  holdHistory(id: string, isHeld: boolean): Promise<void>
  /** Devolve o trecho em MP4, ou null se ele já saiu do histórico. */
  historySegment(id: string, segment: number): Promise<Uint8Array<ArrayBuffer> | null>
  onHistory(callback: (id: string, state: HistoryState) => void): () => void
  /** Devolve o caminho do MP4, ou null se o usuário cancelou. */
  saveClip(id: string): Promise<string | null>
  saveCapture(name: string, jpeg: ArrayBuffer): Promise<string>
  openCapturesFolder(): Promise<void>
  onCameraAlarm(callback: (id: string, state: CameraAlarm) => void): () => void
  updateState(): Promise<UpdateState | null>
  checkUpdate(): Promise<void>
  installUpdate(): Promise<void>
  onUpdateState(callback: (state: UpdateState) => void): () => void
  onCameraIdentity(callback: (id: string, identity: CameraIdentity) => void): () => void
  onClipProgress(callback: (percent: number) => void): () => void
}

declare global {
  interface Window {
    vms: VmsBridge
  }
}
