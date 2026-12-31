import { useEffect, useRef, useState } from 'react'
import { useLiveStream } from '../hooks/useLiveStream'
import { useFollowPerson } from '../hooks/useFollowPerson'
import { useMotionCapture } from '../hooks/useMotionCapture'
import { useHistory } from '../hooks/useHistory'
import type { FollowSettings, FollowStatus } from '../follow'
import { api } from '../services/api'
import { positionAt, positionOf, segmentAt, totalSeconds } from '../timeline'
import { DvrBar } from './DvrBar'
import { ZoomView } from './ZoomView'

const FOLLOW_LABELS: Record<FollowStatus, string> = {
  searching: 'Seguir: procurando pessoa',
  following: 'Seguindo pessoa',
  paused: 'Seguir: pausado, você moveu a câmera',
  stuck: 'Seguir: a câmera não se moveu',
}

interface Props {
  cameraId: string
  cameraName: string
  profileToken: string
  loginCount: number
  renewSession: () => Promise<void>
  /** Movimento avisado pela câmera; null = comparar a imagem. */
  cameraMotion: boolean | null
  cameraPerson: boolean
  follow: FollowSettings
  onError: (message: string) => void
  onLive?: (live: boolean) => void
  onMotion?: (active: boolean) => void
  filter?: string
}

export function VideoPlayer({
  cameraId,
  cameraName,
  profileToken,
  loginCount,
  renewSession,
  cameraMotion,
  cameraPerson,
  follow,
  onError,
  onLive,
  onMotion,
  filter,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const playbackRef = useRef<HTMLVideoElement>(null)
  const { stream, status } = useLiveStream(cameraId, profileToken, loginCount, renewSession)

  const { segments, hasAudio } = useHistory(cameraId, profileToken, stream !== null)
  const total = totalSeconds(segments)
  const [muted, setMuted] = useState(true)
  const [currentId, setCurrentId] = useState<number | null>(null) // null = ao vivo
  const [time, setTime] = useState(0)
  const [paused, setPaused] = useState(false)
  const seekTime = useRef(0)
  // Enquanto o trecho novo não chega, o anterior continua tocando e avisando.
  const loadedId = useRef<number | null>(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream
    onLive?.(stream !== null)
    return () => onLive?.(false)
  }, [stream, onLive])

  const goLive = () => {
    setCurrentId(null)
    setPaused(false)
  }

  useEffect(() => {
    const video = playbackRef.current
    if (currentId === null || !video) return
    setTime(seekTime.current)
    let isCancelled = false
    let url = ''
    const load = async () => {
      const mp4 = await api.historySegment(cameraId, currentId)
      if (isCancelled) return
      if (!mp4) return goLive() // já foi apagado do histórico
      url = URL.createObjectURL(new Blob([mp4], { type: 'video/mp4' }))
      video.src = url
      loadedId.current = currentId
      video.onloadedmetadata = () => {
        video.currentTime = seekTime.current
        if (!pausedRef.current) void video.play().catch(() => undefined)
      }
    }
    void load()
    return () => {
      isCancelled = true
      URL.revokeObjectURL(url)
    }
  }, [currentId])

  const seek = (value: number) => {
    if (currentId === null && value >= total - 0.5) return // ainda ao vivo
    const target = segmentAt(segments, value)
    if (!target) return
    seekTime.current = target.offset
    if (currentId === target.id && playbackRef.current) {
      playbackRef.current.currentTime = seekTime.current
    } else {
      setCurrentId(target.id)
    }
  }

  const togglePause = () => {
    const video = playbackRef.current
    if (!video) return
    if (paused) void video.play().catch(() => undefined)
    else video.pause()
    setPaused(!paused)
  }

  const onEnded = () => {
    if (loadedId.current !== currentId) return
    const next = segments.find((s) => s.id === (currentId ?? -1) + 1)
    if (!next) return goLive()
    seekTime.current = 0
    setCurrentId(next.id)
  }

  const [saveMessage, setSaveMessage] = useState('')
  const [saving, setSaving] = useState(false)

  const saveClip = async () => {
    if (segments.length === 0) return
    setSaving(true)
    setSaveMessage('Preparando…')
    const stopListening = api.onClipProgress((p) => setSaveMessage(`Salvando ${p}%`))
    let message = ''
    try {
      const file = await api.saveClip(cameraId)
      message = file ? 'Salvo ✓' : ''
    } catch (e) {
      message = `Erro: ${(e as Error).message}`
    } finally {
      stopListening()
      setSaving(false)
      setSaveMessage(message)
      if (message) setTimeout(() => setSaveMessage(''), message.startsWith('Erro') ? 8000 : 4000)
    }
  }

  const followStatus = useFollowPerson(cameraId, profileToken, videoRef, follow, onError)
  const { motionActive, lastCapture, motionMarkers } = useMotionCapture(
    cameraId,
    cameraName,
    videoRef,
    cameraMotion,
    cameraPerson || followStatus === 'following' || followStatus === 'stuck',
  )
  useEffect(() => {
    onMotion?.(motionActive)
    return () => onMotion?.(false)
  }, [motionActive, onMotion])

  const position = positionOf(segments, currentId, time)
  const markers = motionMarkers.flatMap((t) => positionAt(segments, t) ?? [])

  return (
    <div className="video">
      <ZoomView filter={filter}>
        <video ref={videoRef} autoPlay muted={muted} playsInline />
        {currentId !== null && (
          <video
            ref={playbackRef}
            className="dvr-video"
            muted={muted}
            playsInline
            onTimeUpdate={(e) => loadedId.current === currentId && setTime(e.currentTarget.currentTime)}
            onEnded={onEnded}
          />
        )}
      </ZoomView>
      {status && <p className="video-status">{status}</p>}
      {followStatus && <span className={`follow-status is-${followStatus}`}>{FOLLOW_LABELS[followStatus]}</span>}
      {lastCapture && <span className="face-toast">Foto salva</span>}
      {(stream || segments.length > 0) && (
        <DvrBar
          total={total}
          position={position}
          live={currentId === null}
          paused={paused}
          onSeek={seek}
          onTogglePause={togglePause}
          onGoLive={goLive}
          hasAudio={hasAudio}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          onSave={saveClip}
          saveMessage={saveMessage}
          saving={saving}
          markers={markers}
        />
      )}
    </div>
  )
}
