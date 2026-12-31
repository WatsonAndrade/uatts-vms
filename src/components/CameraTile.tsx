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
import { cameraNames } from '../cameraName'
import { api } from '../services/api'
import { type FollowSettings, loadFollow, resumeFollow, saveFollow } from '../follow'
import type { CameraAlarm, CameraIdentity, CameraInfo, NearbyCamera } from '../types'
import { CameraIdentityMenu } from './CameraIdentityMenu'
import { CameraSettings } from './CameraSettings'
import { FollowMenu } from './FollowMenu'
import { Icon } from './Icon'
import { PortField } from './PortField'
import { PtzPad } from './PtzPad'
import { PtzPresets } from './PtzPresets'
import { Slider } from './Slider'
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

const hasNativeLogin = (alarm: CameraAlarm | null) => alarm?.status === 'listening' || alarm?.status === 'disabled'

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
  /** Outro player que já mostra a câmera deste IP. */
  findOther: (host: string) => string | undefined
  onShowOther: (key: string) => void
  onHostChange: (host: string) => void
  identity: CameraIdentity
  onRenamed: (identity: CameraIdentity) => void
  onClose: () => void
}

// Num player pequeno o aviso nasce fora da área visível do formulário.
function scrollToNotice(notice: HTMLElement | null): void {
  notice?.scrollIntoView({ block: 'nearest' })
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
  findOther,
  onShowOther,
  onHostChange,
  identity,
  onRenamed,
  onClose,
}: Props) {
  const [host, setHost] = useState(initialHost)
  const [port, setPort] = useState(initialPort)
  const [user, setUser] = useState(initialUser)
  const [pass, setPass] = useState('')
  const [camera, setCamera] = useState<CameraInfo | null>(null)
  const [token, setToken] = useState('')
  const [loginCount, setLoginCount] = useState(0)
  const [hasSavedPassword, setHasSavedPassword] = useState(autoConnect)
  const [showConfig, setShowConfig] = useState(!autoConnect)
  const [busy, setBusy] = useState(autoConnect)
  const [retrying, setRetrying] = useState(autoConnect)
  const preferredProfile = useRef(initialProfile)
  const [error, setError] = useState('')
  const [suggestions, setSuggestions] = useState<NearbyCamera[]>([])
  const [repeatedHost, setRepeatedHost] = useState('')
  const [live, setLive] = useState(false)
  const [motion, setMotion] = useState(false)
  const [alarm, setAlarm] = useState<CameraAlarm | null>(null)
  useEffect(() => api.onCameraAlarm((id, state) => id === sessionId && setAlarm(state)), [sessionId])
  const [enhance, setEnhance] = useState<EnhanceSettings>(() => loadEnhance(sessionId))
  const [follow, setFollow] = useState<FollowSettings>(() => loadFollow(sessionId))
  const [panelOpen, setPanelOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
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
    setPort(info.port) // sem ONVIF, o login passa sozinho para a porta do iCSee
    onHostChange(info.host)
    setRepeatedHost('')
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
    onHostChange(info.host)
  }

  const isSavedPlayer = autoConnect || loginCount > 0
  // O ONVIF de algumas câmeras aceita qualquer senha; o protocolo do iCSee confere.
  const isPasswordRefused = alarm?.status === 'refused'

  const connectTo = async (targetHost: string, allowRepeated = false) => {
    setRetrying(false)
    const isSavedHere = isSavedPlayer && targetHost === initialHost
    if (!allowRepeated && !isSavedHere && findOther(targetHost)) {
      setRepeatedHost(targetHost)
      return
    }
    setBusy(true)
    setError('')
    setSuggestions([])
    try {
      onConnected(await api.connect(sessionId, targetHost, port, user, pass))
      if (pass) setHasSavedPassword(true)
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

  const passwordHint = () => {
    if (isPasswordRefused) return 'Digite a senha do aparelho no iCSee'
    return hasSavedPassword ? 'Senha salva (digite só se ela mudou)' : 'Senha'
  }

  const disconnect = async () => {
    if (camera) await api.disconnect(sessionId, camera.profiles.map((p) => p.token))
    setCamera(null)
    setAlarm(null)
    setSettingsOpen(false)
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

  const changeFollow = async (next: FollowSettings) => {
    setFollow(next)
    saveFollow(sessionId, next)
    if (next.enabled && !follow.enabled) resumeFollow(sessionId)
    if (!next.enabled || follow.enabled || !hasNativeLogin(alarm)) return
    const settings = await api.cameraSettings(sessionId).catch(() => [])
    if (settings.some((s) => s.key === 'track' && s.value === '1')) {
      setError('A câmera também está seguindo sozinha. Desligue "Seguir quem passa" nos Ajustes da câmera.')
    }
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

  const { title, realName, traceable } = cameraNames(identity, camera)
  const otherKey = repeatedHost && repeatedHost === host ? findOther(host) : undefined
  const state = live ? 'live' : camera ? 'wait' : 'off'

  return (
    <section
      id={`player-${sessionId}`}
      className={motion ? 'tile has-motion' : 'tile'}
      ref={tileRef}
      style={initialWidth && initialHeight ? { width: initialWidth, height: initialHeight } : undefined}
    >
      <div className="tile-body">
        <div className="tile-header">
          <span className={`dot dot-${state}`} title={live ? 'Ao vivo' : camera ? 'Conectando' : 'Desconectada'} />
          <strong title={traceable}>{title}</strong>
          {identity.alias && realName && <span className="real-name">{realName}</span>}
          {live && <span className="badge-live">Ao vivo</span>}
          {motion && <span className="badge-motion">{alarm?.person ? 'Pessoa' : 'Movimento'}</span>}
          <span className="tile-actions">
            {live && (
              <select
                title="Melhoria de imagem"
                aria-label="Melhoria de imagem"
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
              <select
                title="Qualidade do vídeo"
                aria-label="Qualidade do vídeo"
                value={token}
                onChange={(e) => changeProfile(e.target.value)}
              >
                {camera.profiles.map((p) => (
                  <option key={p.token} value={p.token}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <button className="icon-btn" title="Tirar foto" aria-label="Tirar foto" disabled={!live} onClick={snapshot}>
              <Icon name="camera" />
            </button>
            <div className="kebab" ref={menuRef}>
              <button
                className="icon-btn"
                title="Mais opções"
                aria-label="Mais opções"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <Icon name="more" />
              </button>
              {menuOpen && (
                <div className="kebab-menu">
                  {isSavedPlayer && (
                    <CameraIdentityMenu
                      cameraId={sessionId}
                      identity={identity}
                      realName={realName}
                      host={initialHost}
                      onRenamed={onRenamed}
                    />
                  )}
                  {camera && <p className="kebab-note">Movimento: {alarmLabel(alarm)}</p>}
                  <button
                    onClick={() => {
                      toggleFullscreen()
                      setMenuOpen(false)
                    }}
                  >
                    <Icon name="fullscreen" />
                    Tela cheia
                  </button>
                  {camera && <FollowMenu cameraId={sessionId} settings={follow} onChange={changeFollow} />}
                  {camera && isPasswordRefused && (
                    <p className="kebab-note">
                      Ajustes da câmera indisponíveis: o iCSee recusou a senha. Digite a senha do aparelho em Conexão, sem mudar a porta.
                    </p>
                  )}
                  {camera && hasNativeLogin(alarm) && (
                    <button
                      onClick={() => {
                        setSettingsOpen(true)
                        setMenuOpen(false)
                      }}
                    >
                      <Icon name="sliders" />
                      Ajustes da câmera
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setShowConfig((v) => !v)
                      setMenuOpen(false)
                    }}
                  >
                    <Icon name="plug" />
                    Conexão
                  </button>
                  <button
                    className="danger"
                    onClick={() => {
                      setMenuOpen(false)
                      onClose()
                    }}
                  >
                    <Icon name="trash" />
                    Remover câmera
                  </button>
                </div>
              )}
            </div>
          </span>
        </div>

        <div className="tile-view">
          {camera && token && (
            <>
              <VideoPlayer
                key={`${sessionId}|${token}`}
                cameraId={sessionId}
                cameraName={traceable}
                profileToken={token}
                loginCount={loginCount}
                renewSession={renewSession}
                cameraMotion={alarm && isAlarmReliable(alarm) ? alarm.motion : null}
                cameraPerson={alarm?.person ?? false}
                follow={follow}
                onError={setError}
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
                      <Slider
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
                <PtzPresets key={identity.serial} cameraId={sessionId} profileToken={token} onError={setError} />
                <PtzPad cameraId={sessionId} profileToken={token} onError={setError} />
              </div>
              {settingsOpen && (
                <CameraSettings key={loginCount} cameraId={sessionId} onClose={() => setSettingsOpen(false)} />
              )}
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
                  {findOther(c.host) && ' — já está na tela'}
                </button>
              ))}
              <input placeholder="IP" value={host} onChange={(e) => setHost(e.target.value)} />
              <PortField port={port} onChange={setPort} />
              <input placeholder="Usuário" value={user} onChange={(e) => setUser(e.target.value)} />
              <input
                type="password"
                placeholder={passwordHint()}
                autoComplete="off"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
              />
              {otherKey && (
                <div className="repeated" role="alert" ref={scrollToNotice}>
                  <p>Esta câmera já está na tela.</p>
                  <button type="button" onClick={() => onShowOther(otherKey)}>
                    Mostrar
                  </button>
                  <button type="button" disabled={busy} onClick={() => connectTo(host, true)}>
                    Conectar mesmo assim
                  </button>
                </div>
              )}
              <button type="submit" disabled={busy || !host}>
                {busy ? 'Conectando…' : hasSavedPassword && !pass ? 'Reconectar com a senha salva' : 'Conectar'}
              </button>
              {camera && (
                <button type="button" onClick={disconnect}>
                  Desconectar
                </button>
              )}
            </form>
          )}
        </div>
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
