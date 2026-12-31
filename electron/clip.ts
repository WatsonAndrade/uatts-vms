import { app, BrowserWindow, dialog } from 'electron'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildMp4 } from './fmp4'
import type { Take } from './history'

function ffmpegPath(): string {
  const base = app.isPackaged ? process.resourcesPath : app.getAppPath()
  return path.join(base, 'bin', 'ffmpeg.exe')
}

function secondsOf({ header, fragments }: Take): number {
  const video = fragments.filter((f) => f.track === header.videoTrack)
  const last = video[video.length - 1]
  return (last.time + last.duration - video[0].time) / (header.timescales.get(header.videoTrack) ?? 1)
}

const COPY_VIDEO = ['-c:v', 'copy']
const AUDIO = ['-c:a', 'aac', '-b:a', '96k']

// Se a câmera mudou de formato no meio do histórico, só recomprimindo os trechos cabem num arquivo.
function joinArgs(files: string[], takes: Take[], listFile: string): string[] {
  const [{ header }] = takes
  if (files.length === 1) return ['-i', files[0], ...COPY_VIDEO, ...AUDIO]
  if (takes.every((take) => take.header.data.equals(header.data))) {
    fs.writeFileSync(listFile, files.map((f) => `file '${path.basename(f)}'`).join('\n'))
    return ['-f', 'concat', '-i', listFile, ...COPY_VIDEO, ...AUDIO]
  }
  const hasAudio = takes.every((take) => take.header.hasAudio)
  const { width, height } = takes[takes.length - 1].header
  const scaled = files.map((_, i) => `[${i}:v]scale=${width}:${height},setsar=1[v${i}];`).join('')
  const labels = files.map((_, i) => (hasAudio ? `[v${i}][${i}:a]` : `[v${i}]`)).join('')
  const graph = `${scaled}${labels}concat=n=${files.length}:v=1:a=${hasAudio ? '1[v][a]' : '0[v]'}`
  return [
    ...files.flatMap((f) => ['-i', f]),
    ...['-filter_complex', graph, '-map', '[v]'],
    ...(hasAudio ? ['-map', '[a]', ...AUDIO] : []),
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-fps_mode', 'vfr'],
  ]
}

function runFfmpeg(args: string[], output: string, seconds: number, onProgress: (percent: number) => void): Promise<void> {
  const common = ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats']
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), [...common, ...args, '-movflags', '+faststart', output], { windowsHide: true })
    let stderr = ''
    proc.stdout.on('data', (chunk: Buffer) => {
      const match = /out_time_us=(\d+)/.exec(chunk.toString())
      if (match) onProgress(Math.min(99, Math.round(Number(match[1]) / 10_000 / seconds)))
    })
    proc.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    proc.on('error', (err) => reject(new Error(`Não consegui abrir o ffmpeg: ${err.message}`)))
    proc.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg falhou (${code}): ${stderr.slice(-300)}`)),
    )
  })
}

/** Junta os trechos num MP4. Sem troca de formato, a imagem sai idêntica à da câmera. */
export async function writeClip(takes: Take[], output: string, onProgress: (percent: number) => void): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uatts-vms-clip-'))
  try {
    const files = takes.map(({ header, fragments }, i) => {
      const file = path.join(dir, `take${i}.mp4`)
      fs.writeFileSync(file, buildMp4(header, fragments))
      return file
    })
    const seconds = takes.reduce((sum, take) => sum + secondsOf(take), 0)
    await runFfmpeg(joinArgs(files, takes, path.join(dir, 'takes.txt')), output, seconds, onProgress)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

export async function saveClip(window: BrowserWindow, takes: Take[]): Promise<string | null> {
  if (takes.length === 0) throw new Error('Histórico vazio')
  if (!fs.existsSync(ffmpegPath())) throw new Error('ffmpeg.exe não encontrado em bin/')

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const pick = await dialog.showSaveDialog(window, {
    title: 'Salvar trecho',
    defaultPath: path.join(app.getPath('videos'), `uatts-vms-${stamp}.mp4`),
    filters: [{ name: 'Vídeo MP4', extensions: ['mp4'] }],
  })
  if (pick.canceled || !pick.filePath) return null

  await writeClip(takes, pick.filePath, (percent) => window.webContents.send('clip:progress', percent))
  return pick.filePath
}
