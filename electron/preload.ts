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
  setSize: (id: string, width: number, height: number) =>
    ipcRenderer.invoke('players:setSize', id, width, height),
  removePlayer: (id: string) => ipcRenderer.invoke('players:remove', id),
  disconnect: (id: string, tokens: string[]) => ipcRenderer.invoke('camera:disconnect', id, tokens),
  webrtc: (id: string, token: string, offerSdp: string) =>
    ipcRenderer.invoke('stream:webrtc', id, token, offerSdp),
  ptzMove: (id: string, token: string, x: number, y: number, zoom: number) =>
    ipcRenderer.invoke('ptz:move', id, token, x, y, zoom),
  ptzStop: (id: string, token: string) => ipcRenderer.invoke('ptz:stop', id, token),
  saveClip: (buffers: ArrayBuffer[], audio: boolean) => ipcRenderer.invoke('clip:save', buffers, audio),
  saveCapture: (name: string, dataUrl: string) => ipcRenderer.invoke('capture:save', name, dataUrl),
  onCameraAlarm: (callback: (id: string, state: unknown) => void) => {
    const handler = (_e: unknown, id: string, state: unknown) => callback(id, state)
    ipcRenderer.on('camera:alarm', handler)
    return () => {
      ipcRenderer.removeListener('camera:alarm', handler)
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
