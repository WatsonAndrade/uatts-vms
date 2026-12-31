import { app, BrowserWindow, dialog } from 'electron'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MAX_SEGMENTS = 100
const MAX_SEGMENT_BYTES = 50 * 1024 * 1024
const SEGMENT_SECONDS = 5

function ffmpegPath(): string {
  const base = app.isPackaged ? process.resourcesPath : app.getAppPath()
  return path.join(base, 'bin', 'ffmpeg.exe')
}

function validate(buffers: unknown): Buffer[] {
  if (!Array.isArray(buffers) || buffers.length === 0 || buffers.length > MAX_SEGMENTS) {
    throw new Error('Histórico vazio ou inválido')
  }
  return buffers.map((b) => {
    if (!(b instanceof ArrayBuffer || ArrayBuffer.isView(b)) || b.byteLength > MAX_SEGMENT_BYTES) {
      throw new Error('Segmento inválido')
    }
    return Buffer.from(b instanceof ArrayBuffer ? b : b.buffer, ArrayBuffer.isView(b) ? b.byteOffset : 0, b.byteLength)
  })
}

// O filtro concat (em vez do demuxer) respeita a duração real de cada segmento.
function runFfmpeg(
  files: string[],
  output: string,
  audio: boolean,
  onProgress: (percent: number) => void,
): Promise<void> {
  const inputs = files.flatMap((f) => ['-i', f])
  const labels = files.map((_, i) => (audio ? `[${i}:v][${i}:a]` : `[${i}:v]`)).join('')
  const graph = `${labels}concat=n=${files.length}:v=1:a=${audio ? 1 : 0}${audio ? '[v][a]' : '[v]'}`
  const audioArgs = audio ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '96k'] : []
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    ...inputs,
    '-filter_complex',
    graph,
    '-map',
    '[v]',
    ...audioArgs,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    '-fps_mode',
    'vfr',
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    output,
  ]
  const totalMs = files.length * SEGMENT_SECONDS * 1000
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), args, { windowsHide: true })
    let stderr = ''
    proc.stdout.on('data', (chunk: Buffer) => {
      const match = /out_time_us=(\d+)/.exec(chunk.toString())
      if (match) onProgress(Math.min(99, Math.round(Number(match[1]) / 10 / totalMs)))
    })
    proc.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    proc.on('error', (err) => reject(new Error(`Não consegui abrir o ffmpeg: ${err.message}`)))
    proc.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg falhou (${code}): ${stderr.slice(-300)}`)),
    )
  })
}

export async function saveClip(
  window: BrowserWindow,
  buffers: unknown,
  withAudio: unknown,
): Promise<string | null> {
  const segments = validate(buffers)
  const audio = withAudio === true
  if (!fs.existsSync(ffmpegPath())) throw new Error('ffmpeg.exe não encontrado em bin/')

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const pick = await dialog.showSaveDialog(window, {
    title: 'Salvar trecho',
    defaultPath: path.join(app.getPath('videos'), `uatts-vms-${stamp}.mp4`),
    filters: [{ name: 'Vídeo MP4', extensions: ['mp4'] }],
  })
  if (pick.canceled || !pick.filePath) return null

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uatts-vms-clip-'))
  try {
    const files = segments.map((data, i) => {
      const file = path.join(dir, `seg${String(i).padStart(3, '0')}.webm`)
      fs.writeFileSync(file, data)
      return file
    })
    const send = (percent: number) => window.webContents.send('clip:progress', percent)
    await runFfmpeg(files, pick.filePath, audio, send)
    send(100)
    return pick.filePath
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
