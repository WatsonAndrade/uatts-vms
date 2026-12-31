import type {
  Adapter,
  CameraAlarm,
  CameraIdentity,
  CameraInfo,
  CameraSetting,
  HistoryState,
  FoundCamera,
  NearbyCamera,
  PlayerSummary,
  Preset,
  UpdateState,
} from '../types'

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
  rename: (id: string, alias: string): Promise<CameraIdentity> => window.vms.rename(id, alias).catch(cleanError),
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
  ptzNudge: (id: string, token: string, x: number, y: number, ms: number): Promise<void> =>
    window.vms.ptzNudge(id, token, x, y, ms).catch(cleanError),
  ptzStop: (id: string, token: string): Promise<void> => window.vms.ptzStop(id, token).catch(cleanError),
  presets: (id: string): Promise<Preset[]> => window.vms.presets(id).catch(cleanError),
  savePreset: (id: string, token: string, name: string): Promise<Preset[]> =>
    window.vms.savePreset(id, token, name).catch(cleanError),
  goToPreset: (id: string, token: string, preset: string): Promise<void> =>
    window.vms.goToPreset(id, token, preset).catch(cleanError),
  removePreset: (id: string, token: string, preset: string): Promise<Preset[]> =>
    window.vms.removePreset(id, token, preset).catch(cleanError),
  cameraSettings: (id: string): Promise<CameraSetting[]> => window.vms.cameraSettings(id).catch(cleanError),
  changeCameraSetting: (id: string, key: string, value: string): Promise<CameraSetting[]> =>
    window.vms.changeCameraSetting(id, key, value).catch(cleanError),
  recordHistory: (id: string, token: string): Promise<void> => window.vms.recordHistory(id, token),
  pauseHistory: (id: string): Promise<void> => window.vms.pauseHistory(id),
  forgetHistory: (id: string): Promise<void> => window.vms.forgetHistory(id),
  holdHistory: (id: string, isHeld: boolean): Promise<void> => window.vms.holdHistory(id, isHeld),
  historySegment: (id: string, segment: number): Promise<Uint8Array<ArrayBuffer> | null> =>
    window.vms.historySegment(id, segment),
  onHistory: (callback: (id: string, state: HistoryState) => void): (() => void) => window.vms.onHistory(callback),
  saveClip: (id: string): Promise<string | null> => window.vms.saveClip(id).catch(cleanError),
  saveCapture: (name: string, jpeg: ArrayBuffer): Promise<string> => window.vms.saveCapture(name, jpeg),
  openCapturesFolder: (): Promise<void> => window.vms.openCapturesFolder(),
  onCameraAlarm: (callback: (id: string, state: CameraAlarm) => void): (() => void) =>
    window.vms.onCameraAlarm(callback),
  updateState: (): Promise<UpdateState | null> => window.vms.updateState(),
  checkUpdate: (): Promise<void> => window.vms.checkUpdate(),
  installUpdate: (): Promise<void> => window.vms.installUpdate(),
  onUpdateState: (callback: (state: UpdateState) => void): (() => void) => window.vms.onUpdateState(callback),
  onCameraIdentity: (callback: (id: string, identity: CameraIdentity) => void): (() => void) =>
    window.vms.onCameraIdentity(callback),
  onClipProgress: (callback: (percent: number) => void): (() => void) => window.vms.onClipProgress(callback),
}
