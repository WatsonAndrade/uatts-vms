import type { Adapter, CameraAlarm, CameraInfo, FoundCamera, NearbyCamera, PlayerSummary } from '../types'

// O Electron prefixa todo erro do main com "Error invoking remote method '...': Error: ".
const cleanError = (error: Error): never => {
  throw new Error(error.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ''))
}

export const api = {
  connectSaved: (sessionId: string): Promise<CameraInfo> =>
    window.vms.connectSaved(sessionId).catch(cleanError),
  nearby: (): Promise<NearbyCamera[]> => window.vms.nearby(),
  players: (): Promise<PlayerSummary[]> => window.vms.players(),
  setProfile: (id: string, token: string): Promise<void> => window.vms.setProfile(id, token),
  setSize: (id: string, width: number, height: number): Promise<void> =>
    window.vms.setSize(id, width, height),
  removePlayer: (id: string): Promise<void> => window.vms.removePlayer(id),
  adapters: (): Promise<Adapter[]> => window.vms.adapters(),
  discover: (adapterAddress?: string): Promise<FoundCamera[]> => window.vms.discover(adapterAddress),
  connect: (sessionId: string, host: string, port: number, user: string, pass: string): Promise<CameraInfo> =>
    window.vms.connect(sessionId, host, port, user, pass).catch(cleanError),
  disconnect: (id: string, tokens: string[]): Promise<void> => window.vms.disconnect(id, tokens),
  webrtc: (id: string, token: string, offerSdp: string): Promise<string> =>
    window.vms.webrtc(id, token, offerSdp).catch(cleanError),
  ptzMove: (id: string, token: string, x: number, y: number, zoom: number): Promise<void> =>
    window.vms.ptzMove(id, token, x, y, zoom).catch(cleanError),
  ptzStop: (id: string, token: string): Promise<void> => window.vms.ptzStop(id, token).catch(cleanError),
  saveClip: (buffers: ArrayBuffer[], audio: boolean): Promise<string | null> =>
    window.vms.saveClip(buffers, audio).catch(cleanError),
  saveCapture: (name: string, dataUrl: string): Promise<string> => window.vms.saveCapture(name, dataUrl),
  onCameraAlarm: (callback: (id: string, state: CameraAlarm) => void): (() => void) =>
    window.vms.onCameraAlarm(callback),
  onClipProgress: (callback: (percent: number) => void): (() => void) => window.vms.onClipProgress(callback),
}
