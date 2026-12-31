import { useEffect, useRef, useState } from 'react'
import { api } from '../services/api'
import { nextSegment, segmentAt, totalSeconds } from '../timeline'
import type { HistorySegment } from '../types'

// Do play() ao primeiro quadro passam uns 250 ms: o trecho seguinte sai antes de o atual acabar.
const LEAD_SECONDS = 0.3
// O navegador avisa o tempo a cada 250 ms; mais perto do fim que isto, um timer acerta o instante.
const SCHEDULE_SECONDS = 1
// Com a janela escondida o navegador não desenha, e o aviso do primeiro quadro não chega.
const FIRST_FRAME_TIMEOUT_MS = LEAD_SECONDS * 1000

interface Slot {
  id: number
  url: string
  /** false = o trecho já foi apagado ou não abriu. */
  ready: Promise<boolean>
}

function firstFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, FIRST_FRAME_TIMEOUT_MS)
    video.requestVideoFrameCallback(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

interface Playback {
  attachPlayer: (index: number) => (video: HTMLVideoElement | null) => void
  /** O player que está na tela. */
  front: number
  /** null = ao vivo. */
  currentId: number | null
  time: number
  paused: boolean
  seek: (position: number) => void
  togglePause: () => void
  goLive: () => void
  onTimeUpdate: (index: number) => void
  onEnded: (index: number) => void
}

// Dois players: um toca enquanto o outro abre o trecho seguinte. Com um só, a imagem e o som paravam a cada troca.
export function usePlayback(cameraId: string, segments: HistorySegment[]): Playback {
  const players = useRef<(HTMLVideoElement | null)[]>([null, null])
  const slots = useRef<(Slot | null)[]>([null, null])
  const frontRef = useRef(0)
  const wanted = useRef<{ id: number; offset: number } | null>(null)
  const pausedRef = useRef(false)
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [front, setFront] = useState(0)
  const [currentId, setCurrentId] = useState<number | null>(null)
  const [time, setTime] = useState(0)
  const [paused, setPaused] = useState(false)
  const isReviewing = currentId !== null

  const changePaused = (value: boolean) => {
    pausedRef.current = value
    setPaused(value)
  }

  const clear = (index: number) => {
    const slot = slots.current[index]
    slots.current[index] = null
    if (!slot?.url) return
    URL.revokeObjectURL(slot.url)
    // Sem isto o player parado continua ocupando um decodificador da placa de vídeo.
    players.current[index]?.removeAttribute('src')
    players.current[index]?.load()
  }

  const load = (index: number, id: number): Slot => {
    clear(index)
    const slot: Slot = { id, url: '', ready: Promise.resolve(false) }
    slots.current[index] = slot
    const open = async () => {
      const mp4 = await api.historySegment(cameraId, id)
      const video = players.current[index]
      if (!mp4 || !video || slots.current[index] !== slot) return false
      slot.url = URL.createObjectURL(new Blob([mp4], { type: 'video/mp4' }))
      return new Promise<boolean>((resolve) => {
        video.onloadeddata = () => resolve(true)
        video.onerror = () => resolve(false)
        video.src = slot.url
      })
    }
    slot.ready = open().catch(() => false)
    return slot
  }

  const cancelAdvance = () => {
    clearTimeout(advanceTimer.current)
    advanceTimer.current = undefined
  }

  const goLive = () => {
    cancelAdvance()
    wanted.current = null
    players.current.forEach((video) => video?.pause())
    clear(0)
    clear(1)
    setCurrentId(null)
    changePaused(false)
  }

  // O trecho atual continua na tela até o novo estar pronto.
  const open = async (id: number, offset: number) => {
    cancelAdvance()
    const target = { id, offset }
    wanted.current = target
    setCurrentId(id)
    setTime(offset)
    const back = 1 - frontRef.current
    const slot = slots.current[back]?.id === id ? slots.current[back] : load(back, id)
    const isReady = await slot.ready
    if (wanted.current !== target) return
    const video = players.current[back]
    if (!isReady || !video) return goLive()
    if (video.currentTime !== target.offset) {
      await new Promise((resolve) => {
        video.addEventListener('seeked', resolve, { once: true })
        video.currentTime = target.offset
      })
      if (wanted.current !== target) return
    }
    // Pode já estar tocando: a pausa veio enquanto ele esperava o primeiro quadro.
    if (pausedRef.current) video.pause()
    else {
      void video.play().catch(() => undefined)
      await firstFrame(video)
      if (wanted.current !== target) {
        if (slots.current[back] === slot && wanted.current?.id !== id) video.pause()
        return
      }
      if (pausedRef.current) video.pause()
    }
    players.current[frontRef.current]?.pause()
    frontRef.current = back
    setFront(back)
  }

  const isShowing = (id: number | null) => id !== null && slots.current[frontRef.current]?.id === id

  const scheduleAdvance = (id: number, video: HTMLVideoElement) => {
    const remaining = video.duration - video.currentTime
    if (advanceTimer.current !== undefined || video.paused || !(remaining <= SCHEDULE_SECONDS)) return
    const next = nextSegment(segments, id)
    if (!next) return
    advanceTimer.current = setTimeout(() => void open(next.id, 0), Math.max(0, remaining - LEAD_SECONDS) * 1000)
  }

  useEffect(() => {
    if (currentId === null || !isShowing(currentId)) return
    const next = nextSegment(segments, currentId)
    const back = 1 - front
    if (next && slots.current[back]?.id !== next.id) load(back, next.id)
  }, [segments, currentId, front])

  // Sem isto, o trecho que está na tela seria apagado para abrir espaço.
  useEffect(() => {
    if (!isReviewing) return
    void api.holdHistory(cameraId, true)
    return () => void api.holdHistory(cameraId, false)
  }, [cameraId, isReviewing])

  useEffect(
    () => () => {
      cancelAdvance()
      wanted.current = null
      clear(0)
      clear(1)
    },
    [],
  )

  return {
    attachPlayer: (index) => (video) => {
      players.current[index] = video
    },
    front,
    currentId,
    time,
    paused,
    seek: (position) => {
      if (!isReviewing && position >= totalSeconds(segments) - 0.5) return // ainda ao vivo
      const target = segmentAt(segments, position)
      if (!target) return
      const video = players.current[frontRef.current]
      if (!isShowing(target.id) || !video) return void open(target.id, target.offset)
      cancelAdvance()
      wanted.current = target
      setCurrentId(target.id)
      setTime(target.offset)
      video.currentTime = target.offset
      if (!pausedRef.current) void video.play().catch(() => undefined)
    },
    togglePause: () => {
      cancelAdvance()
      const video = players.current[frontRef.current]
      if (pausedRef.current) void video?.play().catch(() => undefined)
      else video?.pause()
      changePaused(!pausedRef.current)
    },
    goLive,
    onTimeUpdate: (index) => {
      const video = players.current[index]
      if (index !== frontRef.current || currentId === null || !isShowing(currentId) || !video) return
      setTime(video.currentTime)
      scheduleAdvance(currentId, video)
    },
    onEnded: (index) => {
      if (index !== frontRef.current || currentId === null || !isShowing(currentId)) return
      const next = nextSegment(segments, currentId)
      if (next) void open(next.id, 0)
      else goLive()
    },
  }
}
