import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { addCaptureEvent, setEventThumbnail } from '../eventStore'
import { type FaceCandidate, captureScene, detectFaceCandidate, takePhoto } from '../faceDetector'
import { arePhotosOn, usePhotosOn } from '../photoSetting'
import { api } from '../services/api'
import { type SavedFace, isBetterFace, isSamePhoto, isWorthSaving } from '../yunet'

const CAPTURE_COOLDOWN_MS = 15_000
// O aviso da câmera liga e desliga com a mesma pessoa na sala: só uma ausência maior conta como outra visita.
const ABSENCE_MS = 30_000
// Numa visita longa outra pessoa pode ter entrado.
const MAX_VISIT_MS = 5 * 60_000
const VIDEO_RETRY_MS = 500
const ATTEMPTS = 10
const ATTEMPT_DELAY_MS = 400
// Quem fica no lugar pode levar minutos para se virar: depois da primeira busca, procura com calma.
const WATCH_DELAY_MS = 1500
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
const MARKER_WINDOW_MS = 30 * 60 * 1000 // o histórico passa dos 5 minutos enquanto alguém assiste

interface MotionCaptureState {
  motionActive: boolean
  /** Caminho da última foto salva; volta a null depois de alguns segundos. */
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
  /** A câmera avisou que é uma pessoa. */
  cameraPerson: boolean,
): MotionCaptureState {
  const photosOn = usePhotosOn()
  const usesImage = cameraMotion === null
  const [imageMotion, setImageMotion] = useState(false)
  const motionActive = cameraMotion ?? imageMotion
  const [lastCapture, setLastCapture] = useState<string | null>(null)
  const [motionMarkers, setMotionMarkers] = useState<number[]>([])
  const lastSaved = useRef<SavedFace>({ at: 0, takenAt: 0, faceHeight: 0 })
  const visitStart = useRef(0)
  const absentSince = useRef(0)
  const isPresent = motionActive || cameraPerson

  const save = useCallback(
    async (candidate: FaceCandidate) => {
      // A busca pode terminar depois de o usuário desligar as fotos.
      if (!arePhotosOn()) return candidate.image.close()
      const previous = lastSaved.current
      const { takenAt, faceHeight } = candidate
      const isSaved = isSamePhoto(takenAt, previous)
      const current = isSaved ? { ...previous, faceHeight } : { at: Date.now(), takenAt, faceHeight }
      lastSaved.current = current
      const name = `pessoa-${new Date(takenAt).toISOString().replace(/[:.]/g, '-')}.jpg`
      try {
        const { photo, thumbnail } = await takePhoto(candidate)
        if (isSaved) return setEventThumbnail(sessionId, previous.takenAt, thumbnail)
        const path = await api.saveCapture(name, await photo.arrayBuffer())
        addCaptureEvent({ cameraId: sessionId, cameraName, time: takenAt }, photo, thumbnail)
        setLastCapture(path)
        setTimeout(() => setLastCapture(null), 6000)
      } catch {
        if (lastSaved.current === current) lastSaved.current = previous // tenta de novo no próximo movimento
      }
    },
    [sessionId, cameraName],
  )

  useEffect(() => {
    const now = Date.now()
    if (!isPresent) absentSince.current = now
    else if (now - absentSince.current >= ABSENCE_MS || now - visitStart.current >= MAX_VISIT_MS) visitStart.current = now
  }, [isPresent])

  // De costas não há rosto para achar: a foto da cena sai assim que a câmera avisa.
  useEffect(() => {
    if (!photosOn || !cameraPerson) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const capture = () => {
      if (lastSaved.current.at >= visitStart.current) return
      const video = videoRef.current
      if (!video?.videoWidth) {
        timer = setTimeout(capture, VIDEO_RETRY_MS)
        return
      }
      captureScene(video).then(save, () => undefined)
    }
    capture()
    return () => clearTimeout(timer)
  }, [photosOn, cameraPerson, videoRef, save])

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
    if (!motionActive) return
    const now = Date.now()
    setMotionMarkers((prev) => [...prev, now].filter((t) => now - t < MARKER_WINDOW_MS))
  }, [motionActive])

  // O aviso de pessoa pode chegar depois do de movimento, quando a primeira busca já acabou: ele recomeça a busca.
  useEffect(() => {
    if (!photosOn || !isPresent) return
    const since = visitStart.current
    const savedRecently = () => Date.now() - lastSaved.current.at < CAPTURE_COOLDOWN_MS
    const hasCloseFace = () => lastSaved.current.at >= since && lastSaved.current.faceHeight >= CLOSE_FACE_HEIGHT
    if (hasCloseFace()) return

    let cancelled = false
    const tryFace = async <T extends FaceCandidate | null>(best: T): Promise<FaceCandidate | T> => {
      const video = videoRef.current
      const candidate = video ? await detectFaceCandidate(video).catch(() => null) : null
      if (!candidate || !best) return candidate ?? best
      const [winner, loser] = isBetterFace(candidate, best) ? [candidate, best] : [best, candidate]
      loser.image.close()
      return winner
    }

    const findFace = async (delayMs: number): Promise<FaceCandidate | null> => {
      let best: FaceCandidate | null = null
      // Quem chega ainda pode se aproximar: na primeira busca, só para antes se o rosto já estiver perto.
      for (let i = 0; i < ATTEMPTS && !cancelled; i++) {
        best = await tryFace(best)
        if (best && (delayMs === WATCH_DELAY_MS || best.faceHeight >= CLOSE_FACE_HEIGHT)) break
        await delay(delayMs)
      }
      if (!best) return null
      for (let i = 0; i < REFINE_ATTEMPTS && !cancelled; i++) {
        await delay(REFINE_DELAY_MS)
        best = await tryFace(best)
      }
      return best
    }

    const run = async () => {
      let delayMs = ATTEMPT_DELAY_MS
      do {
        const face = await findFace(delayMs)
        delayMs = WATCH_DELAY_MS
        if (!face) continue
        // Salva mesmo que o movimento já tenha acabado: o rosto encontrado não pode se perder.
        if (isWorthSaving(face, lastSaved.current, since)) {
          await save(face)
          continue
        }
        face.image.close()
        await delay(WATCH_DELAY_MS)
      } while (!cancelled && !hasCloseFace() && (cameraPerson || savedRecently()))
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [photosOn, isPresent, cameraPerson, save, videoRef])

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
