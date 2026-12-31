import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { CameraTile } from './components/CameraTile'
import { EventsPanel } from './components/EventsPanel'
import { Icon } from './components/Icon'
import { Logo } from './components/Logo'
import { UpdateButton, VersionInfo } from './components/UpdateControls'
import { useCaptureEvents } from './eventStore'
import { gridShape } from './gridShape'
import { useUpdate } from './hooks/useUpdate'
import { api } from './services/api'
import { findOpenPlayer } from './openCameras'
import { usePhotosOn } from './photoSetting'
import type { Adapter, CameraIdentity, FoundCamera } from './types'

interface TileSeed {
  key: string
  host: string
  port: number
  user: string
  profileToken: string
  width: number
  height: number
  autoConnect: boolean
  identity: CameraIdentity
}

const emptySeed = (host = '', port = 8899): TileSeed => ({
  key: crypto.randomUUID(),
  host,
  port,
  user: 'admin',
  profileToken: '',
  width: 0,
  height: 0,
  autoConnect: false,
  identity: { alias: '', deviceName: '', serial: '' },
})

function foundDetail(c: FoundCamera): string {
  const protocols = [c.onvif && 'ONVIF', c.xmeye && 'XMEye'].filter(Boolean).join(' e ')
  return [c.name ? c.host : `porta ${c.port}`, protocols].filter(Boolean).join(' · ')
}

type LayoutId = 'free' | '1' | '2' | '3'

const LAYOUTS: { id: LayoutId; title: string }[] = [
  { id: 'free', title: 'Livre: tamanho ajustável' },
  { id: '1', title: '1×1: uma câmera por vez' },
  { id: '2', title: '2×2' },
  { id: '3', title: '3×3' },
]

function LayoutIcon({ id }: { id: LayoutId }) {
  if (id === 'free') {
    return (
      <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4">
        <path d="M6 2H2v4M10 2h4v4M6 14H2v-4M10 14h4v-4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  const n = Number(id)
  const cells = []
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const size = 14 / n - 1.5
      cells.push(<rect key={`${x}-${y}`} x={x * (14 / n) + 1} y={y * (14 / n) + 1} width={size} height={size} rx="1" />)
    }
  }
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor">
      {cells}
    </svg>
  )
}

const SHARPEN_AMOUNTS = [0.25, 0.5, 0.9]

function SharpenFilters() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      {SHARPEN_AMOUNTS.map((a, i) => (
        <filter key={a} id={`uvms-sharp-${i + 1}`} colorInterpolationFilters="sRGB">
          <feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix={`0 ${-a} 0 ${-a} ${1 + 4 * a} ${-a} 0 ${-a} 0`} />
        </filter>
      ))}
    </svg>
  )
}

const LAYOUT_KEY = 'uattsvms.layout'

function loadLayout(): LayoutId {
  try {
    const saved = localStorage.getItem(LAYOUT_KEY)
    return LAYOUTS.some((l) => l.id === saved) ? (saved as LayoutId) : 'free'
  } catch {
    return 'free'
  }
}

function showPlayer(key: string): void {
  const tile = document.getElementById(`player-${key}`)
  tile?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  tile?.animate([{ outline: '3px solid #4f8cff' }, { outline: '3px solid transparent' }], 1800)
}

export default function App() {
  const [layout, setLayout] = useState<LayoutId>(loadLayout)
  const changeLayout = (id: LayoutId) => {
    setLayout(id)
    try {
      localStorage.setItem(LAYOUT_KEY, id)
    } catch {
      // não salvar o layout não atrapalha o uso
    }
  }
  const [adapters, setAdapters] = useState<Adapter[]>([])
  const [adapter, setAdapter] = useState('')
  const [scanned, setScanned] = useState(false)
  const [found, setFound] = useState<FoundCamera[]>([])
  const [tiles, setTiles] = useState<TileSeed[] | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [eventsOpen, setEventsOpen] = useState(false)
  const events = useCaptureEvents()
  const photosOn = usePhotosOn()
  const update = useUpdate()
  const seenCount = useRef(0)
  const unseen = eventsOpen ? 0 : events.length - seenCount.current
  const toggleEvents = () => {
    setEventsOpen((v) => {
      if (!v) seenCount.current = events.length
      return !v
    })
  }

  useEffect(() => {
    api
      .players()
      .then((saved) => {
        setSidebarOpen(saved.length === 0)
        setTiles(
          saved.length
            ? saved.map((p) => ({
                key: p.id,
                host: p.host,
                port: p.port,
                user: p.user,
                profileToken: p.profileToken,
                width: p.width,
                height: p.height,
                autoConnect: p.hasPassword,
                identity: p.identity,
              }))
            : [emptySeed()],
        )
      })
      .catch((e: Error) => {
        setError(e.message)
        setTiles([emptySeed()])
      })
  }, [])

  useEffect(() => {
    api
      .adapters()
      .then((list) => {
        setAdapters(list)
        setAdapter(list[0]?.address ?? '')
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  const discover = async () => {
    setBusy(true)
    setError('')
    try {
      setFound(await api.discover(adapter || undefined))
      setScanned(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const addTile = (host = '', port = 8899) =>
    setTiles((list) => [...(list ?? []), emptySeed(host, port)])

  const setTileHost = (key: string, host: string) =>
    setTiles((list) => (list ?? []).map((t) => (t.key === key ? { ...t, host } : t)))

  const setTileIdentity = (key: string, identity: CameraIdentity) =>
    setTiles((list) => (list ?? []).map((t) => (t.key === key ? { ...t, identity } : t)))

  useEffect(() => api.onCameraIdentity(setTileIdentity), [])

  const removeTile = (key: string) => {
    api.removePlayer(key).catch((e: Error) => setError(e.message))
    setTiles((list) => (list ?? []).filter((t) => t.key !== key))
  }

  const openPlayers = (tiles ?? []).map((t) => ({ key: t.key, host: t.host, serial: t.identity.serial }))

  const count = tiles?.length ?? 0
  const shape = layout === 'free' ? null : gridShape(count, Number(layout))

  return (
    <div className="app">
      <SharpenFilters />
      <header className="topbar">
        <Logo />
        <h1>Uatts VMS</h1>
        <button
          className={sidebarOpen ? 'tool active' : 'tool'}
          title="Buscar e adicionar câmeras"
          aria-expanded={sidebarOpen}
          onClick={() => setSidebarOpen((v) => !v)}
        >
          <Icon name="sidebar" />
          Câmeras
          <span className="count">{count}</span>
        </button>
        <span className="spacer" />
        {update && <UpdateButton update={update} />}
        <button
          className={eventsOpen ? 'tool active' : 'tool'}
          title={photosOn ? 'Fotos de quem apareceu' : 'As fotos automáticas estão desligadas'}
          aria-expanded={eventsOpen}
          onClick={toggleEvents}
        >
          <Icon name="photos" />
          Eventos
          {!photosOn && <span className="count">fotos desligadas</span>}
          {unseen > 0 && <span className="tool-badge">{unseen}</span>}
        </button>
        <div className="segmented" role="group" aria-label="Layout">
          {LAYOUTS.map((l) => (
            <button
              key={l.id}
              className={l.id === layout ? 'active' : ''}
              title={l.title}
              aria-label={l.title}
              aria-pressed={l.id === layout}
              onClick={() => changeLayout(l.id)}
            >
              <LayoutIcon id={l.id} />
            </button>
          ))}
        </div>
        <button className="tool" title="Adicionar câmera pelo IP" onClick={() => addTile()}>
          <Icon name="plus" />
          Adicionar
        </button>
      </header>

      <div className="workspace">
        {sidebarOpen && (
          <aside>
            <h2>Rede</h2>
            <select aria-label="Rede" value={adapter} onChange={(e) => setAdapter(e.target.value)}>
              {adapters.map((a) => (
                <option key={`${a.name}-${a.address}`} value={a.address}>
                  {a.name} — {a.cidr}
                </option>
              ))}
            </select>
            <button className="primary" disabled={busy || !adapter} onClick={discover}>
              <Icon name="search" />
              {busy ? 'Buscando…' : 'Buscar câmeras na rede'}
            </button>
            {scanned && !busy && found.length === 0 && <p className="hint">Nenhuma câmera encontrada nesta rede.</p>}
            {found.length > 0 && <h2>Encontradas</h2>}
            <ul>
              {found.map((c) => {
                const openKey = findOpenPlayer(c, openPlayers)
                const alias = tiles?.find((t) => t.key === openKey)?.identity.alias
                return (
                  <li key={c.host}>
                    <button
                      title={openKey ? 'Mostrar esta câmera' : 'Adicionar esta câmera'}
                      onClick={() => (openKey ? showPlayer(openKey) : addTile(c.host, c.port))}
                    >
                      <strong>{c.name || c.host}</strong>
                      <span className="found-detail">{foundDetail(c)}</span>
                      {!c.reachable && <span className="found-warning">Está em outra faixa de IP</span>}
                      {openKey && (
                        <span className="already-open">
                          <Icon name="check" />
                          Já está na tela{alias && ` como “${alias}”`}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
            {update && <VersionInfo update={update} />}
          </aside>
        )}

        <main>
          {error && <p className="error app-error">{error}</p>}
          <div className="stage">
            <div
              className={shape ? `grid grid-fixed${layout === '1' ? ' grid-1' : ''}` : 'grid'}
              style={shape ? ({ '--columns': shape.columns, '--rows': shape.rows } as CSSProperties) : undefined}
            >
              {(tiles ?? []).map((t) => (
                <CameraTile
                  key={t.key}
                  sessionId={t.key}
                  initialHost={t.host}
                  initialPort={t.port}
                  initialUser={t.user}
                  initialProfile={t.profileToken}
                  initialWidth={t.width}
                  initialHeight={t.height}
                  autoConnect={t.autoConnect}
                  freeSize={layout === 'free'}
                  findOther={(host) => findOpenPlayer({ host }, openPlayers, t.key)}
                  onShowOther={showPlayer}
                  identity={t.identity}
                  onRenamed={(identity) => setTileIdentity(t.key, identity)}
                  onHostChange={(host) => setTileHost(t.key, host)}
                  onClose={() => removeTile(t.key)}
                />
              ))}
            </div>
            {tiles?.length === 0 && (
              <div className="empty">
                <p>Nenhuma câmera na tela</p>
                <button className="primary" onClick={() => setSidebarOpen(true)}>
                  <Icon name="search" />
                  Buscar câmeras
                </button>
              </div>
            )}
          </div>
          {eventsOpen && <EventsPanel onClose={() => setEventsOpen(false)} />}
        </main>
      </div>
    </div>
  )
}
