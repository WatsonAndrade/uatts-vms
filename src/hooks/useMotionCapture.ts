import { type RefObject, useEffect, useRef, useState } from 'react'
import { addCaptureEvent } from '../eventStore'
import { type FaceCandidate, detectFaceCandidate, finalizeCapture } from '../faceDetector'
import { api } from '../services/api'

const CAPTURE_COOLDOWN_MS = 15_000
const ATTEMPTS = 10
const ATTEMPT_DELAY_MS = 400
// O desfoque varia de quadro a quadro: depois do primeiro rosto, procura um mais nítido.
const REFINE_ATTEMPTS = 3
const REFINE_DELAY_MS = 150

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Comparação entre quadros, usada enquanto o alarme da câmera não provar que funciona.
const SAMPLE_W = 40
const SAMPLE_H = 22
const SAMPLE_INTERVAL_MS = 700
const MOTION_THRESHOLD = 14 // diferença média de luma (0-255)
const CALM_SAMPLES_TO_CLEAR = 3 // amostras paradas seguidas
const MARKER_WINDOW_MS = 5 * 60 * 1000 // mesma janela do histórico

interface MotionCaptureState {
  motionActive: boolean
  /** Caminho do último rosto salvo; volta a null depois de alguns segundos. */
  lastCapture: string | null
  /** Início de cada movimento, em epoch ms. */
  motionMarkers: number[]
}

export function useMotionCapture(
  sessionId: string,
  cameraName: string,
  videoRef: RefObject<HTMLVideoElement | null>,
  /** null = a câmera não avisa, então compara a imagem. */
  cameraMotion: boolean | null,
): MotionCaptureState {
  const usesImage = cameraMotion === null
  const [imageMotion, setImageMotion] = useState(false)
  const motionActive = cameraMotion ?? imageMotion
  const [lastCapture, setLastCapture] = useState<string | null>(null)
  const [motionMarkers, setMotionMarkers] = useState<number[]>([])
  const lastCaptureAt = useRef(0)
  const wasActive = useRef(false)

  useEffect(() => {
    if (!usesImage) return
    const canvas = document.createElement('canvas')
    canvas.width = SAMPLE_W
    canvas.height = SAMPLE_H
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return

    let previous: Uint8ClampedArray | null = null
    let calmStreak = 0

    const timer = setInterval(() => {
      const video = videoRef.current
      if (!video || !video.videoWidth) return
      try {
        ctx.drawImage(video, 0, 0, SAMPLE_W, SAMPLE_H)
        const data = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data
        if (previous) {
          let total = 0
          for (let i = 0; i < data.length; i += 4) {
            const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
            const prevLuma = 0.299 * previous[i] + 0.587 * previous[i + 1] + 0.114 * previous[i + 2]
            total += Math.abs(luma - prevLuma)
          }
          const meanDiff = total / (data.length / 4)
          if (meanDiff > MOTION_THRESHOLD) {
            calmStreak = 0
            setImageMotion(true)
          } else if (++calmStreak >= CALM_SAMPLES_TO_CLEAR) {
            setImageMotion(false)
          }
        }
        previous = data
      } catch {
        // quadro ainda indisponível
      }
    }, SAMPLE_INTERVAL_MS)
    return () => {
      clearInterval(timer)
      setImageMotion(false)
    }
  }, [usesImage, videoRef])

  useEffect(() => {
    if (!motionActive || wasActive.current) {
      wasActive.current = motionActive
      return
    }
    wasActive.current = true

    const now = Date.now()
    setMotionMarkers((prev) => [...prev, now].filter((t) => now - t < MARKER_WINDOW_MS))

    if (now - lastCaptureAt.current < CAPTURE_COOLDOWN_MS) return

    let cancelled = false
    const run = async () => {
      let best: FaceCandidate | null = null
      for (let i = 0; i < ATTEMPTS && !cancelled; i++) {
        const video = videoRef.current
        const candidate = video ? await detectFaceCandidate(video).catch(() => null) : null
        if (candidate) {
          best = candidate
          break
        }
        await delay(ATTEMPT_DELAY_MS)
      }
      if (!best) return

      for (let j = 0; j < REFINE_ATTEMPTS && !cancelled; j++) {
        await delay(REFINE_DELAY_MS)
        const video = videoRef.current
        const candidate = video ? await detectFaceCandidate(video).catch(() => null) : null
        if (!candidate) continue
        if (candidate.sharpness > best.sharpness) {
          best.image.close()
          best = candidate
        } else {
          candidate.image.close()
        }
      }
      if (cancelled) {
        best.image.close()
        return
      }

      lastCaptureAt.current = Date.now()
      const name = `pessoa-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
      try {
        const dataUrl = await finalizeCapture(best)
        const path = await api.saveCapture(name, dataUrl)
        if (!cancelled) {
          setLastCapture(path)
          addCaptureEvent({ cameraId: sessionId, cameraName, time: Date.now(), thumbnail: dataUrl })
          setTimeout(() => setLastCapture(null), 6000)
        }
      } catch {
        // tenta de novo no próximo movimento
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [motionActive, sessionId, cameraName, videoRef])

  useEffect(() => {
    if (motionMarkers.length === 0) return
    const timer = setInterval(() => {
      const now = Date.now()
      setMotionMarkers((prev) => prev.filter((t) => now - t < MARKER_WINDOW_MS))
    }, 10_000)
    return () => clearInterval(timer)
  }, [motionMarkers.length])

  return { motionActive, lastCapture, motionMarkers }
}
