import { contextBridge, ipcRenderer } from 'electron'

const api = {
  adapters: () => ipcRenderer.invoke('network:adapters'),
  discover: (adapterAddress?: string) => ipcRenderer.invoke('camera:discover', adapterAddress),
  connect: (sessionId: string, host: string, port: number, user: string, pass: string) =>
    ipcRenderer.invoke('camera:connect', sessionId, host, port, user, pass),
  connectSaved: (sessionId: string) => ipcRenderer.invoke('camera:connectSaved', sessionId),
  nearby: () => ipcRenderer.invoke('camera:nearby'),
  players: () => ipcRenderer.invoke('players:list'),
  setProfile: (id: string, token: string) => ipcRenderer.invoke('players:setProfile', id, token),
  rename: (id: string, alias: string) => ipcRenderer.invoke('players:rename', id, alias),
  setSize: (id: string, width: number, height: number) =>
    ipcRenderer.invoke('players:setSize', id, width, height),
  removePlayer: (id: string) => ipcRenderer.invoke('players:remove', id),
  disconnect: (id: string, tokens: string[]) => ipcRenderer.invoke('camera:disconnect', id, tokens),
  webrtc: (id: string, token: string, offerSdp: string) =>
    ipcRenderer.invoke('stream:webrtc', id, token, offerSdp),
  ptzMove: (id: string, token: string, x: number, y: number, zoom: number) =>
    ipcRenderer.invoke('ptz:move', id, token, x, y, zoom),
  ptzNudge: (id: string, token: string, x: number, y: number, ms: number) =>
    ipcRenderer.invoke('ptz:nudge', id, token, x, y, ms),
  ptzStop: (id: string, token: string) => ipcRenderer.invoke('ptz:stop', id, token),
  presets: (id: string) => ipcRenderer.invoke('presets:list', id),
  savePreset: (id: string, token: string, name: string) => ipcRenderer.invoke('presets:save', id, token, name),
  goToPreset: (id: string, token: string, preset: string) =>
    ipcRenderer.invoke('presets:goTo', id, token, preset),
  removePreset: (id: string, token: string, preset: string) =>
    ipcRenderer.invoke('presets:remove', id, token, preset),
  cameraSettings: (id: string) => ipcRenderer.invoke('settings:read', id),
  changeCameraSetting: (id: string, key: string, value: string) =>
    ipcRenderer.invoke('settings:change', id, key, value),
  recordHistory: (id: string, token: string) => ipcRenderer.invoke('history:record', id, token),
  pauseHistory: (id: string) => ipcRenderer.invoke('history:pause', id),
  forgetHistory: (id: string) => ipcRenderer.invoke('history:forget', id),
  holdHistory: (id: string, isHeld: boolean) => ipcRenderer.invoke('history:hold', id, isHeld),
  historySegment: (id: string, segment: number) => ipcRenderer.invoke('history:segment', id, segment),
  onHistory: (callback: (id: string, state: unknown) => void) => {
    const handler = (_e: unknown, id: string, state: unknown) => callback(id, state)
    ipcRenderer.on('history:state', handler)
    return () => {
      ipcRenderer.removeListener('history:state', handler)
    }
  },
  saveClip: (id: string) => ipcRenderer.invoke('clip:save', id),
  saveCapture: (name: string, jpeg: ArrayBuffer) => ipcRenderer.invoke('capture:save', name, jpeg),
  openCapturesFolder: () => ipcRenderer.invoke('capture:openFolder'),
  onCameraAlarm: (callback: (id: string, state: unknown) => void) => {
    const handler = (_e: unknown, id: string, state: unknown) => callback(id, state)
    ipcRenderer.on('camera:alarm', handler)
    return () => {
      ipcRenderer.removeListener('camera:alarm', handler)
    }
  },
  updateState: () => ipcRenderer.invoke('update:state'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateState: (callback: (state: unknown) => void) => {
    const handler = (_e: unknown, state: unknown) => callback(state)
    ipcRenderer.on('update:state', handler)
    return () => {
      ipcRenderer.removeListener('update:state', handler)
    }
  },
  onCameraIdentity: (callback: (id: string, identity: unknown) => void) => {
    const handler = (_e: unknown, id: string, identity: unknown) => callback(id, identity)
    ipcRenderer.on('camera:identity', handler)
    return () => {
      ipcRenderer.removeListener('camera:identity', handler)
    }
  },
  onClipProgress: (callback: (percent: number) => void) => {
    const handler = (_e: unknown, percent: number) => callback(percent)
    ipcRenderer.on('clip:progress', handler)
    return () => {
      ipcRenderer.removeListener('clip:progress', handler)
    }
  },
}

contextBridge.exposeInMainWorld('vms', api)
