/** Um quadro de vídeo ou um pedaço de som, do jeito que o go2rtc manda. */
export interface Fragment {
  data: Buffer
  track: number
  /** Em unidades do relógio da faixa. */
  time: number
  duration: number
  isKeyframe: boolean
}

export interface Header {
  data: Buffer
  timescales: Map<number, number>
  videoTrack: number
  width: number
  height: number
  hasAudio: boolean
}

interface Box {
  type: string
  start: number
  body: number
  end: number
}

const BOX_HEADER = 8
const MAX_BOX_BYTES = 32 * 1024 * 1024
const NOT_A_KEYFRAME = 0x10000
const TFHD_BASE_OFFSET = 0x1
const TFHD_DESCRIPTION = 0x2
const TFHD_DURATION = 0x8
const TFHD_SIZE = 0x10
const TFHD_FLAGS = 0x20

function boxes(data: Buffer, from: number, to: number): Box[] {
  const found: Box[] = []
  for (let start = from; start + BOX_HEADER <= to; ) {
    const size = data.readUInt32BE(start)
    if (size < BOX_HEADER || start + size > to) throw new Error('MP4 inválido')
    found.push({ type: data.toString('latin1', start + 4, start + 8), start, body: start + BOX_HEADER, end: start + size })
    start += size
  }
  return found
}

function child(data: Buffer, parent: Box, ...path: string[]): Box {
  return path.reduce((box, type) => {
    const next = boxes(data, box.body, box.end).find((b) => b.type === type)
    if (!next) throw new Error(`MP4 sem ${type}`)
    return next
  }, parent)
}

function parseHeader(data: Buffer): Header {
  const moov = child(data, { type: '', start: 0, body: 0, end: data.length }, 'moov')
  const timescales = new Map<number, number>()
  let videoTrack = 0
  let width = 0
  let height = 0
  let hasAudio = false
  for (const trak of boxes(data, moov.body, moov.end).filter((b) => b.type === 'trak')) {
    const tkhd = child(data, trak, 'tkhd')
    const mdhd = child(data, trak, 'mdia', 'mdhd')
    const hdlr = child(data, trak, 'mdia', 'hdlr')
    const track = data.readUInt32BE(tkhd.body + (data[tkhd.body] === 1 ? 20 : 12))
    timescales.set(track, data.readUInt32BE(mdhd.body + (data[mdhd.body] === 1 ? 20 : 12)))
    const kind = data.toString('latin1', hdlr.body + 8, hdlr.body + 12)
    if (kind === 'vide') {
      videoTrack = track
      width = data.readUInt16BE(tkhd.end - 8)
      height = data.readUInt16BE(tkhd.end - 4)
    }
    if (kind === 'soun') hasAudio = true
  }
  if (!videoTrack) throw new Error('MP4 sem vídeo')
  return { data, timescales, videoTrack, width, height, hasAudio }
}

function timeBox(data: Buffer): Box {
  return child(data, { type: '', start: 0, body: 0, end: data.length }, 'moof', 'traf', 'tfdt')
}

function readTime(data: Buffer, tfdt: Box): number {
  return data[tfdt.body] === 1 ? Number(data.readBigUInt64BE(tfdt.body + 4)) : data.readUInt32BE(tfdt.body + 4)
}

function parseFragment(data: Buffer): Fragment {
  const tfhd = child(data, { type: '', start: 0, body: 0, end: data.length }, 'moof', 'traf', 'tfhd')
  const present = data.readUInt32BE(tfhd.body) & 0xffffff
  let at = tfhd.body + 8 + (present & TFHD_BASE_OFFSET ? 8 : 0) + (present & TFHD_DESCRIPTION ? 4 : 0)
  const next = (flag: number) => {
    if (!(present & flag)) return 0
    at += 4
    return data.readUInt32BE(at - 4)
  }
  const duration = next(TFHD_DURATION)
  next(TFHD_SIZE)
  const flags = next(TFHD_FLAGS)
  return {
    data,
    track: data.readUInt32BE(tfhd.body + 4),
    time: readTime(data, timeBox(data)),
    duration,
    isKeyframe: (flags & NOT_A_KEYFRAME) === 0,
  }
}

/** Junta os pedaços da rede e devolve o cabeçalho e os quadros que já chegaram inteiros. */
export function createReader(onHeader: (header: Header) => void, onFragment: (fragment: Fragment) => void) {
  let pending = Buffer.alloc(0)
  let group: Buffer[] = []

  return (chunk: Uint8Array): void => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : Buffer.from(chunk)
    let start = 0
    while (pending.length - start >= BOX_HEADER) {
      const size = pending.readUInt32BE(start)
      if (size < BOX_HEADER || size > MAX_BOX_BYTES) throw new Error('MP4 inválido')
      if (pending.length - start < size) break
      const type = pending.toString('latin1', start + 4, start + 8)
      group.push(pending.subarray(start, start + size))
      start += size
      if (type !== 'moov' && type !== 'mdat') continue
      const data = Buffer.concat(group)
      group = []
      if (type === 'moov') onHeader(parseHeader(data))
      else onFragment(parseFragment(data))
    }
    pending = pending.subarray(start)
  }
}

/** Imagem e som no mesmo relógio, começando no zero. */
export interface Part {
  fragments: Fragment[]
  seconds: number
}

// Diferença maior que esta entre imagem e som é falha de um deles, não relógio atrasado.
const MAX_CLOCK_DRIFT = 0.2

// Câmeras XM contam o tempo da imagem uns 6% devagar; o do som anda certo. Em horas isso vira minutos,
// e o player congelava a imagem esperando o som. A imagem é esticada para durar o mesmo que ele.
export function alignTracks(header: Header, fragments: Fragment[]): Part {
  const scaleOf = (fragment: Fragment) => header.timescales.get(fragment.track) ?? 1
  const video = fragments.filter((f) => f.track === header.videoTrack)
  const audio = fragments.filter((f) => f.track !== header.videoTrack)
  const span = (track: Fragment[]) => {
    const last = track.at(-1)
    return last ? (last.time + last.duration - track[0].time) / scaleOf(last) : 0
  }
  const videoSeconds = span(video)
  const ratio = span(audio) / videoSeconds
  const stretch = Math.abs(ratio - 1) <= MAX_CLOCK_DRIFT ? ratio : 1
  const seconds = videoSeconds * stretch
  const aligned = fragments.flatMap((fragment) => {
    const isVideo = fragment.track === header.videoTrack
    const time = Math.round((fragment.time - (isVideo ? video : audio)[0].time) * (isVideo ? stretch : 1))
    return time >= 0 && time < seconds * scaleOf(fragment) ? [{ ...fragment, time }] : []
  })
  return { fragments: aligned, seconds }
}

/** Monta um MP4 com as partes em sequência, sem tocar na imagem nem no som. */
export function buildMp4(header: Header, parts: Part[]): Buffer {
  let start = 0
  const shifted = parts.flatMap(({ fragments, seconds }) => {
    const partStart = start
    start += seconds
    return fragments.map((fragment) => {
      const time = fragment.time + Math.round(partStart * (header.timescales.get(fragment.track) ?? 1))
      const data = Buffer.from(fragment.data)
      const tfdt = timeBox(data)
      if (data[tfdt.body] === 1) data.writeBigUInt64BE(BigInt(time), tfdt.body + 4)
      else data.writeUInt32BE(time, tfdt.body + 4)
      return data
    })
  })
  return Buffer.concat([header.data, ...shifted])
}
