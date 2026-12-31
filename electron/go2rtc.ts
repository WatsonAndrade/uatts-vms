import { app } from 'electron'
import { type ChildProcess, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const API = 'http://127.0.0.1:1984'

let proc: ChildProcess | null = null
let starting: Promise<void> | null = null
const registered = new Set<string>()

function binaryPath(): string {
  const base = app.isPackaged ? process.resourcesPath : app.getAppPath()
  return path.join(base, 'bin', 'go2rtc.exe')
}

function writeConfig(): string {
  const file = path.join(app.getPath('userData'), 'go2rtc.yaml')
  // Só loopback e log mínimo: as URLs carregam a senha da câmera.
  const yaml = ['api:', '  listen: "127.0.0.1:1984"', 'rtsp:', '  listen: ""', 'log:', '  level: error', ''].join('\n')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, yaml)
  return file
}

async function waitReady(): Promise<void> {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${API}/api/streams`)
      if (res.ok) return
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('go2rtc não respondeu')
}

export function ensureGo2rtc(): Promise<void> {
  if (proc && !proc.killed) return starting ?? Promise.resolve()
  const exe = binaryPath()
  if (!fs.existsSync(exe)) return Promise.reject(new Error('go2rtc.exe não encontrado em bin/'))
  registered.clear()
  proc = spawn(exe, ['-config', writeConfig()], { stdio: 'ignore', windowsHide: true })
  proc.once('exit', () => {
    proc = null
    starting = null
    registered.clear()
  })
  starting = waitReady()
  return starting
}

export function stopGo2rtc(): void {
  proc?.kill()
  proc = null
  starting = null
}

export async function addStream(name: string, src: string): Promise<void> {
  if (registered.has(name)) return
  const url = `${API}/api/streams?name=${encodeURIComponent(name)}&src=${encodeURIComponent(src)}`
  // PUT gravaria a URL, com a senha, no go2rtc.yaml.
  const res = await fetch(url, { method: 'PATCH' })
  if (!res.ok) throw new Error(`go2rtc recusou o stream (${res.status})`)
  registered.add(name)
}

export async function removeStream(name: string): Promise<void> {
  registered.delete(name)
  if (!proc) return
  await fetch(`${API}/api/streams?src=${encodeURIComponent(name)}`, { method: 'DELETE' }).catch(() => undefined)
}

export async function removeStreams(prefix: string): Promise<void> {
  await Promise.all([...registered].filter((name) => name.startsWith(prefix)).map(removeStream))
}

/** O vídeo como a câmera manda, sem recomprimir. */
export async function openMp4(name: string, signal: AbortSignal): Promise<AsyncIterable<Uint8Array>> {
  // MP4 não aceita o som G.711 das câmeras: o go2rtc troca por FLAC, que não perde nada.
  const res = await fetch(`${API}/api/stream.mp4?src=${encodeURIComponent(name)}&mp4=flac`, { signal })
  if (!res.ok || !res.body) throw new Error(`go2rtc não entregou o vídeo (${res.status})`)
  return res.body
}

export async function webrtcAnswer(name: string, offerSdp: string): Promise<string> {
  const res = await fetch(`${API}/api/webrtc?src=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp' },
    body: offerSdp,
  })
  if (!res.ok) throw new Error(`go2rtc falhou ao negociar o vídeo (${res.status})`)
  return res.text()
}
