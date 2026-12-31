import { app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

const MAX_BYTES = 32 * 1024 * 1024
const NAME_RE = /^[A-Za-z0-9._-]{1,120}\.jpg$/
const JPEG_START = Buffer.from([0xff, 0xd8, 0xff])

function folder(): string {
  const dir = path.join(app.getPath('pictures'), 'Uatts VMS')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function saveCapture(name: unknown, jpeg: unknown): string {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw new Error('Nome de arquivo inválido')
  if (!(jpeg instanceof ArrayBuffer) || jpeg.byteLength > MAX_BYTES) throw new Error('Imagem inválida')
  const buffer = Buffer.from(jpeg)
  if (!buffer.subarray(0, JPEG_START.length).equals(JPEG_START)) throw new Error('Imagem inválida')

  const file = path.join(folder(), name)
  fs.writeFileSync(file, buffer)
  return file
}

export async function openCapturesFolder(): Promise<void> {
  const error = await shell.openPath(folder())
  if (error) throw new Error('Não foi possível abrir a pasta das fotos')
}
