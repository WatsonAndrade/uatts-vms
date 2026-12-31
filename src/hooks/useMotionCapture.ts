import { type RefObject, useEffect, useRef, useState } from 'react'
import { addCaptureEvent } from '../eventStore'
import { type FaceCandidate, detectFaceCandidate, finalizeCapture } from '../faceDetector'
import { api } from '../services/api'
import { type SavedFace, isBetterFace, isWorthSaving } from '../yunet'

const CAPTURE_COOLDOWN_MS = 15_000
const ATTEMPTS = 10
const ATTEMPT_DELAY_MS = 400
const CLOSE_FACE_HEIGHT = 160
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
  const lastSaved = useRef<SavedFace>({ at: 0, faceHeight: 0 })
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

    const savedRecently = () => Date.now() - lastSaved.current.at < CAPTURE_COOLDOWN_MS
    if (savedRecently() && lastSaved.current.faceHeight >= CLOSE_FACE_HEIGHT) return

    let cancelled = false
    const tryFace = async <T extends FaceCandidate | null>(best: T): Promise<FaceCandidate | T> => {
      const video = videoRef.current
      const candidate = video ? await detectFaceCandidate(video).catch(() => null) : null
      if (!candidate || !best) return candidate ?? best
      const [winner, loser] = isBetterFace(candidate, best) ? [candidate, best] : [best, candidate]
      loser.image.close()
      return winner
    }

    const findFace = async (): Promise<FaceCandidate | null> => {
      let best: FaceCandidate | null = null
      // Quem está longe ainda pode se aproximar: só para antes se o rosto já estiver perto.
      for (let i = 0; i < ATTEMPTS && !cancelled; i++) {
        best = await tryFace(best)
        if (best && best.faceHeight >= CLOSE_FACE_HEIGHT) break
        await delay(ATTEMPT_DELAY_MS)
      }
      if (!best) return null
      for (let i = 0; i < REFINE_ATTEMPTS && !cancelled; i++) {
        await delay(REFINE_DELAY_MS)
        best = await tryFace(best)
      }
      return best
    }

    const save = async (face: FaceCandidate) => {
      lastSaved.current = { at: Date.now(), faceHeight: face.faceHeight }
      const name = `pessoa-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
      try {
        const dataUrl = await finalizeCapture(face)
        const path = await api.saveCapture(name, dataUrl)
        addCaptureEvent({ cameraId: sessionId, cameraName, time: Date.now(), thumbnail: dataUrl })
        setLastCapture(path)
        setTimeout(() => setLastCapture(null), 6000)
      } catch {
        // tenta de novo no próximo movimento
      }
    }

    const run = async () => {
      do {
        const since = Date.now() - CAPTURE_COOLDOWN_MS
        const face = await findFace()
        if (!face) continue
        // Salva mesmo que o movimento já tenha acabado: o rosto encontrado não pode se perder.
        if (isWorthSaving(face, lastSaved.current, since)) await save(face)
        else face.image.close()
      } while (!cancelled && savedRecently() && lastSaved.current.faceHeight < CLOSE_FACE_HEIGHT)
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
