export interface FoundCamera {
  host: string
  port: number
  onvif: boolean
  xmeye: boolean
  openPorts: number[]
  name: string
  serial: string
  reachable: boolean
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

export interface PlayerSummary {
  id: string
  host: string
  port: number
  user: string
  profileToken: string
  width: number
  height: number
  hasPassword: boolean
}

export interface CameraAlarm {
  status: 'listening' | 'disabled' | 'refused' | 'encrypted' | 'unsupported' | 'offline'
  /** Já avisou algum movimento. */
  proven: boolean
  motion: boolean
  person: boolean
}

export interface VmsBridge {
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
  ptzStop(id: string, token: string): Promise<void>
  /** Devolve o caminho do MP4, ou null se o usuário cancelou. */
  saveClip(buffers: ArrayBuffer[], audio: boolean): Promise<string | null>
  saveCapture(name: string, dataUrl: string): Promise<string>
  onCameraAlarm(callback: (id: string, state: CameraAlarm) => void): () => void
  onClipProgress(callback: (percent: number) => void): () => void
}

declare global {
  interface Window {
    vms: VmsBridge
  }
}
