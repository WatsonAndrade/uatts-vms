import { type FormEvent, useEffect, useRef, useState } from 'react'
import {
  type EnhanceMode,
  type EnhanceSettings,
  type Values,
  MODES,
  filterFor,
  loadEnhance,
  saveEnhance,
  useAutoEnhance,
  valuesFor,
} from '../enhance'
import { api } from '../services/api'
import type { CameraAlarm, CameraInfo, NearbyCamera } from '../types'
import { PtzPad } from './PtzPad'
import { VideoPlayer } from './VideoPlayer'

const ALARM_LABELS: Record<CameraAlarm['status'], string> = {
  listening: 'esperando o 1º aviso da câmera',
  disabled: 'pela imagem (detecção desligada na câmera)',
  refused: 'pela imagem (câmera recusou o login do alarme)',
  encrypted: 'pela imagem (firmware pede criptografia)',
  unsupported: 'pela imagem (câmera sem alarme compatível)',
  offline: 'pela imagem (alarme da câmera fora do ar)',
}

function alarmLabel(alarm: CameraAlarm | null): string {
  if (!alarm) return 'pela imagem'
  return isAlarmReliable(alarm) ? 'avisado pela câmera' : ALARM_LABELS[alarm.status]
}

const isAlarmReliable = (alarm: CameraAlarm) => alarm.status === 'listening' && alarm.proven

const RETRY_SECONDS = 15

interface Props {
  sessionId: string
  initialHost: string
  initialPort: number
  initialUser: string
  initialProfile: string
  /** Tamanho salvo em px; 0 = padrão. */
  initialWidth: number
  initialHeight: number
  autoConnect: boolean
  freeSize: boolean
  onClose: () => void
}

export function CameraTile({
  sessionId,
  initialHost,
  initialPort,
  initialUser,
  initialProfile,
  initialWidth,
  initialHeight,
  autoConnect,
  freeSize,
  onClose,
}: Props) {
  const [host, setHost] = useState(initialHost)
  const [port, setPort] = useState(initialPort)
  const [user, setUser] = useState(initialUser)
  const [pass, setPass] = useState('')
  const [camera, setCamera] = useState<CameraInfo | null>(null)
  const [token, setToken] = useState('')
  const [loginCount, setLoginCount] = useState(0)
  const [showConfig, setShowConfig] = useState(!autoConnect)
  const [busy, setBusy] = useState(autoConnect)
  const [retrying, setRetrying] = useState(autoConnect)
  const preferredProfile = useRef(initialProfile)
  const [error, setError] = useState('')
  const [suggestions, setSuggestions] = useState<NearbyCamera[]>([])
  const [live, setLive] = useState(false)
  const [motion, setMotion] = useState(false)
  const [alarm, setAlarm] = useState<CameraAlarm | null>(null)
  useEffect(() => api.onCameraAlarm((id, state) => id === sessionId && setAlarm(state)), [sessionId])
  const [enhance, setEnhance] = useState<EnhanceSettings>(() => loadEnhance(sessionId))
  const [panelOpen, setPanelOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onClick = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [menuOpen])

  const cameraRef = useRef<CameraInfo | null>(null)
  cameraRef.current = camera
  const tileRef = useRef<HTMLElement>(null)
  const lastSize = useRef({ w: initialWidth, h: initialHeight })
  const freeSizeRef = useRef(freeSize)
  freeSizeRef.current = freeSize

  const persistSize = () => {
    const el = tileRef.current
    if (!el || !freeSizeRef.current || document.fullscreenElement) return
    const w = Math.round(el.offsetWidth)
    const h = Math.round(el.offsetHeight)
    if (w === lastSize.current.w && h === lastSize.current.h) return
    lastSize.current = { w, h }
    api.setSize(sessionId, w, h).catch(() => undefined)
  }

  useEffect(() => {
    const el = tileRef.current
    if (!el) return
    let timer: ReturnType<typeof setTimeout>
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = setTimeout(persistSize, 500)
    })
    observer.observe(el)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [sessionId])

  useEffect(
    () => () => {
      const current = cameraRef.current
      if (current) void api.disconnect(sessionId, current.profiles.map((p) => p.token))
    },
    [sessionId],
  )

  const onConnected = (info: CameraInfo) => {
    const chosen = info.profiles.find((p) => p.token === preferredProfile.current) ?? info.profiles[0]
    setCamera(info)
    setRetrying(false)
    setError('')
    setSuggestions([])
    setLoginCount((n) => n + 1)
    setHost(info.host) // o IP pode ter mudado desde a última conexão
    setToken(chosen?.token ?? '')
    setShowConfig(false)
    setPass('')
  }

  // Só sugere: a senha salva vai para o aparelho escolhido, então quem decide é o usuário.
  const suggestCameras = async (triedHost: string) => {
    const nearby = await api.nearby().catch(() => [])
    if (!cameraRef.current) setSuggestions(nearby.filter((c) => c.host !== triedHost))
  }

  // Senha recusada não é repetida: a câmera bloquearia o usuário.
  useEffect(() => {
    if (!retrying) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const attempt = async () => {
      try {
        const info = await api.connectSaved(sessionId)
        if (cancelled) return
        onConnected(info)
      } catch (err) {
        if (cancelled) return
        const { message } = err as Error
        setError(message)
        setShowConfig(true)
        void suggestCameras(initialHost)
        if (/senha/i.test(message)) setRetrying(false)
        else timer = setTimeout(attempt, RETRY_SECONDS * 1000)
      }
      setBusy(false)
    }
    timer = setTimeout(attempt)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [retrying, sessionId, initialHost])

  const stopRetrying = () => {
    if (!retrying) return
    setRetrying(false)
    setBusy(false)
  }

  const renewSession = async () => {
    const info = await api.connectSaved(sessionId)
    setHost(info.host)
  }

  const connectTo = async (targetHost: string) => {
    setRetrying(false)
    setBusy(true)
    setError('')
    setSuggestions([])
    try {
      onConnected(await api.connect(sessionId, targetHost, port, user, pass))
      lastSize.current = { w: 0, h: 0 } // player recém-salvo: grava o tamanho atual
      persistSize()
    } catch (err) {
      setError((err as Error).message)
      void suggestCameras(targetHost)
    } finally {
      setBusy(false)
    }
  }

  const connect = (e: FormEvent) => {
    e.preventDefault()
    void connectTo(host)
  }

  const disconnect = async () => {
    if (camera) await api.disconnect(sessionId, camera.profiles.map((p) => p.token))
    setCamera(null)
    setAlarm(null)
    setToken('')
    setShowConfig(true)
  }

  const changeProfile = (value: string) => {
    preferredProfile.current = value
    setToken(value)
    api.setProfile(sessionId, value).catch((err: Error) => setError(err.message))
  }

  const autoValues = useAutoEnhance(tileRef, enhance.mode === 'auto' && live)
  const filter = filterFor(valuesFor(enhance, autoValues))

  const updateEnhance = (next: EnhanceSettings) => {
    setEnhance(next)
    saveEnhance(sessionId, next)
  }

  const changeMode = (mode: EnhanceMode) => {
    updateEnhance({ ...enhance, mode })
    setPanelOpen(mode === 'manual')
  }

  const changeManual = (field: keyof Values, value: number) =>
    updateEnhance({ ...enhance, manual: { ...enhance.manual, [field]: value } })

  const snapshot = () => {
    const video = tileRef.current?.querySelector<HTMLVideoElement>('video.dvr-video, video')
    if (!video || !video.videoWidth) return setError('Sem imagem para capturar.')
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (ctx) ctx.filter = filter
    ctx?.drawImage(video, 0, 0)
    const link = document.createElement('a')
    link.href = canvas.toDataURL('image/png')
    link.download = `uatts-vms-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
    link.click()
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void tileRef.current?.requestFullscreen()
  }

  const title = camera ? `${camera.manufacturer} ${camera.model}`.trim() : 'Nova câmera'
  const hasSavedPassword = autoConnect || loginCount > 0
  const state = live ? 'live' : camera ? 'wait' : 'off'

  return (
    <section
      className={motion ? 'tile has-motion' : 'tile'}
      ref={tileRef}
      style={freeSize && initialWidth && initialHeight ? { width: initialWidth, height: initialHeight } : undefined}
    >
      <div className="tile-body">
        <div className="tile-header">
          <span className={`dot dot-${state}`} title={live ? 'Ao vivo' : camera ? 'Conectando' : 'Desconectada'} />
          <strong title={title}>{title}</strong>
          {live && <span className="badge-live">AO VIVO</span>}
          {motion && <span className="badge-motion">{alarm?.person ? 'PESSOA' : 'MOVIMENTO'}</span>}
          <span className="tile-actions">
            {live && (
              <select
                title="Melhoria de imagem"
                value={enhance.mode}
                onChange={(e) => changeMode(e.target.value as EnhanceMode)}
              >
                {MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}
            {camera && camera.profiles.length > 1 && (
              <select value={token} onChange={(e) => changeProfile(e.target.value)}>
                {camera.profiles.map((p) => (
                  <option key={p.token} value={p.token}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <button className="icon-btn" title="Capturar imagem" disabled={!live} onClick={snapshot}>
              📷
            </button>
            <div className="kebab" ref={menuRef}>
              <button className="icon-btn" title="Mais opções" onClick={() => setMenuOpen((v) => !v)}>
                ⋮
              </button>
              {menuOpen && (
                <div className="kebab-menu">
                  {camera && <p className="kebab-note">Movimento: {alarmLabel(alarm)}</p>}
                  <button
                    onClick={() => {
                      toggleFullscreen()
                      setMenuOpen(false)
                    }}
                  >
                    ⛶ Tela cheia
                  </button>
                  <button
                    onClick={() => {
                      setShowConfig((v) => !v)
                      setMenuOpen(false)
                    }}
                  >
                    ⚙ Configurações
                  </button>
                  <button
                    className="danger"
                    onClick={() => {
                      setMenuOpen(false)
                      onClose()
                    }}
                  >
                    ✕ Remover player
                  </button>
                </div>
              )}
            </div>
          </span>
        </div>

        {camera && token && (
          <>
            <VideoPlayer
              key={`${sessionId}|${token}`}
              cameraId={sessionId}
              cameraName={title}
              profileToken={token}
              loginCount={loginCount}
              renewSession={renewSession}
              cameraMotion={alarm && isAlarmReliable(alarm) ? alarm.motion : null}
              onLive={setLive}
              onMotion={setMotion}
              filter={filter}
            />
            {enhance.mode === 'manual' && panelOpen && (
              <div className="enh-panel">
                {(
                  [
                    ['brightness', 'Brilho', 0.5, 2, 0.05],
                    ['contrast', 'Contraste', 0.5, 2, 0.05],
                    ['sharp', 'Nitidez', 0, 3, 1],
                  ] as const
                ).map(([field, label, min, max, step]) => (
                  <label key={field}>
                    <span>{label}</span>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      step={step}
                      value={enhance.manual[field]}
                      onChange={(e) => changeManual(field, Number(e.target.value))}
                    />
                  </label>
                ))}
              </div>
            )}
            <div className="ptz-overlay">
              <PtzPad cameraId={sessionId} profileToken={token} onError={setError} />
            </div>
          </>
        )}

        {busy && !camera && <p className="video-status">Conectando…</p>}

        {showConfig && (
          <form className="tile-config" onSubmit={connect} onChange={stopRetrying}>
            {suggestions.map((c) => (
              <button
                key={c.host}
                type="button"
                className="suggestion"
                disabled={busy}
                onClick={() => {
                  setHost(c.host)
                  void connectTo(c.host)
                }}
              >
                Conectar em {c.host}
                {c.name && ` (${c.name})`}
              </button>
            ))}
            <input placeholder="IP" value={host} onChange={(e) => setHost(e.target.value)} />
            <input
              type="number"
              placeholder="Porta ONVIF"
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
            />
            <input placeholder="Usuário" value={user} onChange={(e) => setUser(e.target.value)} />
            <input
              type="password"
              placeholder={hasSavedPassword ? 'Senha salva ✓ (digite só se ela mudou)' : 'Senha'}
              autoComplete="off"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
            <button type="submit" disabled={busy || !host}>
              {busy ? 'Conectando…' : hasSavedPassword ? 'Reconectar com a senha salva' : 'Conectar'}
            </button>
            {camera && (
              <button type="button" onClick={disconnect}>
                Desconectar
              </button>
            )}
          </form>
        )}
      </div>

      {error && (
        <p className="error">
          {error}
          {retrying && ` — tentando de novo a cada ${RETRY_SECONDS} s`}
        </p>
      )}
    </section>
  )
}
