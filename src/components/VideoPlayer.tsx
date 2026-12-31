import { useEffect, useRef, useState } from 'react'
import { useLiveStream } from '../hooks/useLiveStream'
import { useFollowPerson } from '../hooks/useFollowPerson'
import { useMotionCapture } from '../hooks/useMotionCapture'
import { useHistory } from '../hooks/useHistory'
import { usePlayback } from '../hooks/usePlayback'
import type { FollowSettings, FollowStatus } from '../follow'
import { api } from '../services/api'
import { positionAt, positionOf, totalSeconds } from '../timeline'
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
  const { stream, status } = useLiveStream(cameraId, profileToken, loginCount, renewSession)

  const { segments, hasAudio } = useHistory(cameraId, profileToken, stream !== null)
  const total = totalSeconds(segments)
  const [muted, setMuted] = useState(true)
  const playback = usePlayback(cameraId, segments)

  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream
    onLive?.(stream !== null)
    return () => onLive?.(false)
  }, [stream, onLive])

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
      message = file ? 'Salvo' : ''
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

  const position = positionOf(segments, playback.currentId, playback.time)
  const markers = motionMarkers.flatMap((t) => positionAt(segments, t) ?? [])

  return (
    <div className="video">
      <ZoomView filter={filter}>
        <video ref={videoRef} autoPlay muted={muted} playsInline />
        {[0, 1].map((index) => (
          <video
            key={index}
            ref={playback.attachPlayer(index)}
            className={`dvr-video${playback.currentId !== null && playback.front === index ? ' is-front' : ''}`}
            muted={muted || playback.front !== index}
            playsInline
            preload="auto"
            onTimeUpdate={() => playback.onTimeUpdate(index)}
            onEnded={() => playback.onEnded(index)}
          />
        ))}
      </ZoomView>
      {status && <p className="video-status">{status}</p>}
      {followStatus && <span className={`follow-status is-${followStatus}`}>{FOLLOW_LABELS[followStatus]}</span>}
      {lastCapture && <span className="face-toast">Foto salva</span>}
      {(stream || segments.length > 0) && (
        <DvrBar
          total={total}
          position={position}
          live={playback.currentId === null}
          paused={playback.paused}
          onSeek={playback.seek}
          onTogglePause={playback.togglePause}
          onGoLive={playback.goLive}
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
