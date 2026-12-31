import { useEffect, useRef, useState } from 'react'
import { useLiveStream } from '../hooks/useLiveStream'
import { useFollowPerson } from '../hooks/useFollowPerson'
import { useMotionCapture } from '../hooks/useMotionCapture'
import { SEGMENT_SECONDS, useRollingRecorder } from '../hooks/useRollingRecorder'
import type { FollowSettings, FollowStatus } from '../follow'
import { api } from '../services/api'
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

  const { store, count, hasAudio } = useRollingRecorder(stream)
  const [muted, setMuted] = useState(true)
  const [currentId, setCurrentId] = useState<number | null>(null) // null = ao vivo
  const [time, setTime] = useState(0)
  const [paused, setPaused] = useState(false)
  const seekTime = useRef(0)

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
    const segment = store.current.find((s) => s.id === currentId)
    if (!segment) return goLive() // já foi apagado do histórico
    const url = URL.createObjectURL(segment.blob)
    video.src = url
    video.onloadedmetadata = () => {
      video.currentTime = seekTime.current
      if (!paused) void video.play().catch(() => undefined)
    }
    return () => URL.revokeObjectURL(url)
  }, [currentId])

  const seek = (value: number) => {
    const segments = store.current
    if (segments.length === 0) return
    if (currentId === null && value >= segments.length * SEGMENT_SECONDS - 0.5) return // ainda ao vivo
    const target = segments[Math.min(segments.length - 1, Math.floor(value / SEGMENT_SECONDS))]
    seekTime.current = value - segments.indexOf(target) * SEGMENT_SECONDS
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
    const next = store.current.find((s) => s.id === (currentId ?? -1) + 1)
    if (!next) return goLive()
    seekTime.current = 0
    setCurrentId(next.id)
  }

  const [saveMessage, setSaveMessage] = useState('')
  const [saving, setSaving] = useState(false)

  const saveClip = async () => {
    const segments = [...store.current]
    if (segments.length === 0) return
    setSaving(true)
    setSaveMessage('Preparando…')
    const stopListening = api.onClipProgress((p) => setSaveMessage(`Salvando ${p}%`))
    let message = ''
    try {
      const buffers = await Promise.all(segments.map((s) => s.blob.arrayBuffer()))
      const file = await api.saveClip(buffers, hasAudio)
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

  const total = count * SEGMENT_SECONDS
  const index = store.current.findIndex((s) => s.id === currentId)
  const position = index < 0 ? 0 : index * SEGMENT_SECONDS + time
  // De horário do movimento para posição na barra.
  const markers = motionMarkers.flatMap((t) => {
    const i = store.current.filter((s) => s.startedAt <= t).length - 1
    if (i < 0) return []
    const offset = Math.min(SEGMENT_SECONDS, (t - store.current[i].startedAt) / 1000)
    return [i * SEGMENT_SECONDS + offset]
  })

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
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onEnded={onEnded}
          />
        )}
      </ZoomView>
      {status && <p className="video-status">{status}</p>}
      {followStatus && <span className={`follow-status is-${followStatus}`}>{FOLLOW_LABELS[followStatus]}</span>}
      {lastCapture && <span className="face-toast">Foto salva</span>}
      {(stream || count > 0) && (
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
