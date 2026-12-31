import { type Fragment, type Header, buildMp4, createReader } from './fmp4'

const SEGMENT_SECONDS = 5
const HISTORY_SECONDS = 5 * 60
// Só câmera acima de 5 Mbps chega aqui antes dos 5 minutos, ou quem deixa o histórico pausado.
const MAX_BYTES = 200 * 1024 * 1024
const MAX_GAP_SECONDS = 2
const RETRY_MS = 2000

export interface SegmentInfo {
  id: number
  /** Epoch ms: entre um trecho e outro pode haver uma queda. */
  startedAt: number
  seconds: number
}

export interface HistoryState {
  segments: SegmentInfo[]
  hasAudio: boolean
}

/** Vídeo contínuo: uma queda da câmera começa outro. */
export interface Take {
  header: Header
  fragments: Fragment[]
}

interface Segment extends SegmentInfo, Take {
  take: number
  end: number
  bytes: number
}

export function createHistory(onChange: (state: HistoryState) => void, now: () => number = Date.now) {
  let segments: Segment[] = []
  let current: Segment | null = null
  let nextId = 0
  let take = 0
  let hasAudio = false
  let isHeld = false

  const publish = () =>
    onChange({ segments: segments.map(({ id, startedAt, seconds }) => ({ id, startedAt, seconds })), hasAudio })

  const trim = () => {
    let seconds = segments.reduce((sum, s) => sum + s.seconds, 0)
    let bytes = segments.reduce((sum, s) => sum + s.bytes, 0)
    let removed = 0
    const isTooLong = () => !isHeld && seconds - segments[removed].seconds >= HISTORY_SECONDS
    while (removed < segments.length - 1 && (isTooLong() || bytes > MAX_BYTES)) {
      seconds -= segments[removed].seconds
      bytes -= segments[removed].bytes
      removed++
    }
    segments = segments.slice(removed)
  }

  const closeSegment = () => {
    if (!current) return
    const scale = current.header.timescales.get(current.header.videoTrack) ?? 1
    segments = [...segments, { ...current, seconds: (current.end - current.fragments[0].time) / scale }]
    current = null
    trim()
    publish()
  }

  const addVideo = (header: Header, fragment: Fragment) => {
    const scale = header.timescales.get(header.videoTrack) ?? 1
    if (current && Math.abs(fragment.time - current.end) > MAX_GAP_SECONDS * scale) {
      closeSegment()
      take++
    }
    if (current && fragment.isKeyframe && fragment.time - current.fragments[0].time >= SEGMENT_SECONDS * scale) {
      closeSegment()
    }
    if (!current) {
      if (!fragment.isKeyframe) return // sem o quadro inteiro, o trecho não abre
      current = { id: nextId++, startedAt: now(), seconds: 0, header, fragments: [], take, end: 0, bytes: 0 }
    }
    current.end = fragment.time + fragment.duration
    keep(fragment)
  }

  // O trecho em gravação é a única parte que muda: copiar a lista a cada quadro custaria caro.
  const keep = (fragment: Fragment) => {
    if (!current) return
    current.fragments.push(fragment)
    current.bytes += fragment.data.length
  }

  return {
    /** Devolve por onde entram os dados de uma conexão nova. */
    begin(): (chunk: Uint8Array) => void {
      take++
      let header: Header | null = null
      return createReader(
        (received) => {
          header = received
          hasAudio = received.hasAudio
          publish()
        },
        (fragment) => {
          if (!header) return
          if (fragment.track === header.videoTrack) addVideo(header, fragment)
          else keep(fragment)
        },
      )
    },
    end: closeSegment,
    /** Enquanto alguém assiste, só o limite de memória apaga trechos. */
    hold(value: boolean): void {
      isHeld = value
      trim()
      publish()
    },
    read(id: number): Buffer | null {
      const segment = segments.find((s) => s.id === id)
      return segment ? buildMp4(segment.header, segment.fragments) : null
    },
    /** Tudo que há para salvar, inclusive o trecho que ainda está gravando. */
    takes(): Take[] {
      const all = current ? [...segments, current] : segments
      return [...new Set(all.map((s) => s.take))].map((number) => {
        const parts = all.filter((s) => s.take === number)
        return { header: parts[0].header, fragments: parts.flatMap((s) => s.fragments) }
      })
    },
  }
}

export type History = ReturnType<typeof createHistory>

type OpenVideo = (signal: AbortSignal) => Promise<AsyncIterable<Uint8Array>>

/** Grava até o sinal, reabrindo o vídeo quando ele cai. */
export async function keepRecording(history: History, open: OpenVideo, signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      const video = await open(signal)
      const write = history.begin()
      for await (const chunk of video) write(chunk)
    } catch {
      // câmera fora do ar ou gravação encerrada: quem avisa a queda é o player
    }
    history.end()
    if (!signal.aborted) await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
  }
}
