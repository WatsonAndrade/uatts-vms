import { app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

const MAX_BYTES = 8 * 1024 * 1024
const NAME_RE = /^[A-Za-z0-9._-]{1,120}\.png$/

function folder(): string {
  const dir = path.join(app.getPath('pictures'), 'Uatts VMS')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function saveCapture(name: unknown, dataUrl: unknown): string {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw new Error('Nome de arquivo inválido')
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
    throw new Error('Imagem inválida')
  }
  const base64 = dataUrl.slice('data:image/png;base64,'.length)
  const buffer = Buffer.from(base64, 'base64')
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) throw new Error('Imagem inválida')

  const file = path.join(folder(), name)
  fs.writeFileSync(file, buffer)
  return file
}

export async function openCapturesFolder(): Promise<void> {
  const error = await shell.openPath(folder())
  if (error) throw new Error('Não foi possível abrir a pasta das fotos')
}
