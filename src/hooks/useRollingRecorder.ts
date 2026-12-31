import { useEffect, useRef, useState } from 'react'

export const SEGMENT_SECONDS = 5
const MAX_SEGMENTS = 60 // 60 × 5 s = 5 minutos
const VIDEO_BITS_PER_SECOND = 2_500_000
// Com o vídeo parado, o gravador gera só o cabeçalho do arquivo (~110 bytes), que não toca nem exporta.
const MIN_SEGMENT_BYTES = 1024
const H264 = 'video/webm;codecs=h264' // gasta metade da CPU do VP8
const VP8 = 'video/webm;codecs=vp8'
// Gravador que para antes disso falhou: espera um pouco em vez de reiniciar sem parar.
const FAILED_SEGMENT_MS = 1000

export interface Segment {
  /** Número sequencial: o próximo segmento é sempre id + 1, mesmo após apagar os antigos. */
  id: number
  blob: Blob
  /** Início da gravação (epoch ms): entre um segmento e outro pode haver uma queda. */
  startedAt: number
}

// O histórico sobrevive à troca de stream: o que houve antes da queda é o que importa.
export function useRollingRecorder(stream: MediaStream | null) {
  const store = useRef<Segment[]>([])
  const nextId = useRef(0)
  const [count, setCount] = useState(0)
  const [hasAudio, setHasAudio] = useState(false) // do histórico: não muda durante uma queda

  useEffect(() => {
    const segments = store.current
    const tracks = stream?.getVideoTracks() ?? []
    if (!stream || tracks.length === 0 || typeof MediaRecorder === 'undefined') return

    const media = new MediaStream([...tracks, ...stream.getAudioTracks()])
    const withAudio = stream.getAudioTracks().length > 0
    setHasAudio(withAudio)
    let stopped = false
    let recorder: MediaRecorder | null = null
    let timer: ReturnType<typeof setTimeout>
    let format = MediaRecorder.isTypeSupported(H264) ? H264 : VP8

    const startSegment = () => {
      const current = new MediaRecorder(media, {
        mimeType: withAudio ? `${format},opus` : format,
        videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
      })
      const chunks: Blob[] = []
      const startedAt = Date.now()
      current.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      current.onerror = () => {
        format = VP8
      }
      current.onstop = () => {
        const blob = new Blob(chunks, { type: current.mimeType })
        if (blob.size >= MIN_SEGMENT_BYTES) {
          segments.push({ id: nextId.current++, blob, startedAt })
          if (segments.length > MAX_SEGMENTS) segments.shift()
          setCount(segments.length)
        }
        if (stopped || !media.active) return
        if (Date.now() - startedAt < FAILED_SEGMENT_MS) timer = setTimeout(startSegment, FAILED_SEGMENT_MS)
        else startSegment()
      }
      current.start()
      recorder = current
      timer = setTimeout(() => current.state !== 'inactive' && current.stop(), SEGMENT_SECONDS * 1000)
    }

    startSegment()
    return () => {
      stopped = true
      clearTimeout(timer)
      if (recorder && recorder.state !== 'inactive') recorder.stop()
    }
  }, [stream])

  return { store, count, hasAudio }
}
