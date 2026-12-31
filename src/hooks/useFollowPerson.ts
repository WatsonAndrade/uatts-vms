import { type RefObject, useEffect, useState } from 'react'
import { detectPeople } from '../faceDetector'
import {
  type FollowSettings,
  type FollowStatus,
  type Nudge,
  START_PACE,
  getReversed,
  homeOf,
  isFollowPaused,
  learnNudge,
  offsetOf,
  pickPerson,
  planNudge,
  redoNudge,
  saveReversed,
  setReversed,
} from '../follow'
import type { PersonBox } from '../person'
import { type Scene, cameraTravel, captureScene, hasChanged } from '../scene'
import { api } from '../services/api'

const SEARCH_MS = 1000
const CONFIRM_MS = 300
// Com a cena parada, a IA só confere de vez em quando: ela é o que mais gasta CPU.
const RECHECK_MS = 10_000
const PAUSED_MS = 1000
const SPEED = 0.5
// O vídeo chega atrasado: olhar antes disso mediria a câmera ainda parada.
const SETTLE_MS = 1500
const FORGET_MS = 5000
const RETURN_MS = 20_000
// Fim de curso, ou câmera que não obedece: insistir só gastaria o motor.
const MAX_STALLED = 4
const REST_MS = 30_000
const RETRY_MS = 3000
const FAILURES_TO_WARN = 5

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Mantém a pessoa enquadrada movendo a câmera pelo app. Devolve null quando está desligado. */
export function useFollowPerson(
  cameraId: string,
  profileToken: string,
  videoRef: RefObject<HTMLVideoElement | null>,
  { enabled, home }: FollowSettings,
  onError: (message: string) => void,
): FollowStatus | null {
  const [status, setStatus] = useState<FollowStatus | null>(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let pace = START_PACE
    let target: PersonBox | null = null
    let lastSeen = 0
    let isAway = false
    let stalled = 0
    let restUntil = 0
    let lastFrame = -1
    let emptyScene: Scene | null = null
    let emptySince = 0
    setStatus('searching')

    const forget = () => {
      target = null
      stalled = 0
      restUntil = 0
      setStatus('searching')
    }

    const lose = async () => {
      const absent = Date.now() - lastSeen
      if (absent >= FORGET_MS) forget()
      if (!isAway || absent < RETURN_MS) return
      const preset = homeOf(home, await api.presets(cameraId))
      if (preset) {
        await api.goToPreset(cameraId, profileToken, preset)
        await delay(SETTLE_MS)
      }
      isAway = false
    }

    /** Move e confere na imagem para onde a câmera virou, mesmo que a pessoa tenha saído do quadro. */
    const move = async (nudge: Nudge, video: HTMLVideoElement, isRedo = false): Promise<void> => {
      const { axis, direction, ms } = nudge
      const reversed = getReversed(cameraId)
      const speed = (reversed[axis] ? -direction : direction) * SPEED
      const before = captureScene(video)
      const { totalVideoFrames } = video.getVideoPlaybackQuality()
      isAway = true
      await api.ptzNudge(cameraId, profileToken, axis === 'x' ? speed : 0, axis === 'y' ? speed : 0, ms)
      await delay(SETTLE_MS)
      if (cancelled || isFollowPaused(cameraId)) return
      if (video.getVideoPlaybackQuality().totalVideoFrames === totalVideoFrames) return
      const travel = cameraTravel(before, captureScene(video))
      if (!travel) return
      if (getReversed(cameraId)[axis] !== reversed[axis]) return // o usuário inverteu no menu durante o toque
      const lesson = learnNudge(pace, nudge, travel)
      pace = lesson.pace
      stalled = lesson.result === 'stalled' ? stalled + 1 : 0
      // Só guarda o sentido confirmado: alguém passando perto pode enganar uma medição.
      if (lesson.result === 'moved') saveReversed(cameraId, axis, reversed[axis])
      if (lesson.result !== 'wrongWay') return
      setReversed(cameraId, axis, !reversed[axis])
      if (!isRedo) await move(redoNudge(nudge, pace), video, true)
    }

    /** Devolve quanto esperar até olhar de novo. */
    const follow = async (person: PersonBox, video: HTMLVideoElement): Promise<number> => {
      const isConfirmed = target !== null
      target = person
      lastSeen = Date.now()
      if (!isConfirmed) return CONFIRM_MS // um engano de um quadro só não pode mexer na câmera
      const offset = offsetOf(person, video.videoWidth, video.videoHeight)
      const nudge = planNudge(offset, pace)
      if (!nudge) {
        stalled = 0
        setStatus('following')
        return SEARCH_MS
      }
      if (stalled >= MAX_STALLED) {
        stalled = 0
        pace = START_PACE
        restUntil = Date.now() + REST_MS
      }
      if (Date.now() < restUntil) {
        setStatus('stuck')
        return SEARCH_MS
      }

      setStatus('following')
      await move(nudge, video)
      return 0
    }

    const step = async (): Promise<number> => {
      if (isFollowPaused(cameraId)) {
        forget()
        setStatus('paused')
        isAway = false
        return PAUSED_MS
      }
      const video = videoRef.current
      if (!video?.videoWidth) return SEARCH_MS
      // Com o vídeo parado, o último quadro continua na tela e moveria a câmera às cegas.
      const frame = video.getVideoPlaybackQuality().totalVideoFrames
      if (frame === lastFrame) {
        if (Date.now() - lastSeen >= FORGET_MS) forget()
        return SEARCH_MS
      }
      lastFrame = frame
      const scene = captureScene(video)
      const isStill = emptyScene && Date.now() - emptySince < RECHECK_MS && !hasChanged(emptyScene, scene)
      if (target || !isStill) {
        const person = pickPerson(await detectPeople(video), target)
        if (cancelled || isFollowPaused(cameraId)) return 0
        emptyScene = person ? null : scene
        emptySince = Date.now()
        if (person) return follow(person, video)
      }
      await lose()
      return SEARCH_MS
    }

    const run = async () => {
      let failures = 0
      while (!cancelled) {
        try {
          await delay(await step())
          failures = 0
        } catch (error) {
          failures++
          if (!cancelled && failures === FAILURES_TO_WARN) {
            isAway = false // a câmera pode recusar a posição de retorno: insistir pararia o seguir
            onError(`Não consegui seguir a pessoa, mas continuo tentando: ${(error as Error).message}`)
          }
          await delay(RETRY_MS)
        }
      }
    }
    void run()
    return () => {
      cancelled = true
      setStatus(null)
    }
  }, [enabled, home, cameraId, profileToken, videoRef, onError])

  return status
}
