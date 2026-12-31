// Baixa para bin/ os programas que o app usa e não vão no repositório.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const TOOLS = [
  {
    exe: 'go2rtc.exe',
    url: 'https://github.com/AlexxIT/go2rtc/releases/download/v1.9.15/go2rtc_win64.zip',
    sha256: '5b448fc90f15c925406d8da0984301985e385050222c1c2bbdf0a76fe4b1e9cb',
    entry: 'go2rtc.exe',
  },
  {
    exe: 'ffmpeg.exe',
    url: 'https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip',
    sha256: '60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba',
    entry: 'ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe',
  },
]

// O tar do Windows abre zip; o do Git, que pode vir antes no PATH, não.
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
const BIN = path.resolve(import.meta.dirname, '..', 'bin')

async function download({ url, sha256 }) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} respondeu ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  const actual = createHash('sha256').update(data).digest('hex')
  if (actual !== sha256) throw new Error(`${url} veio diferente do esperado (sha256 ${actual})`)
  return data
}

async function install(tool, workDir) {
  const zip = path.join(workDir, `${tool.exe}.zip`)
  fs.writeFileSync(zip, await download(tool))
  const { status, stderr } = spawnSync(TAR, ['-xf', zip, '-C', workDir, tool.entry], { encoding: 'utf8' })
  if (status !== 0) throw new Error(`Não consegui extrair ${tool.exe}: ${stderr}`)
  fs.copyFileSync(path.join(workDir, tool.entry), path.join(BIN, tool.exe))
  console.log(`${tool.exe} pronto`)
}

const missing = TOOLS.filter((tool) => !fs.existsSync(path.join(BIN, tool.exe)))
fs.mkdirSync(BIN, { recursive: true })
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uatts-vms-'))
try {
  await Promise.all(missing.map((tool) => install(tool, workDir)))
} finally {
  fs.rmSync(workDir, { recursive: true, force: true })
}
