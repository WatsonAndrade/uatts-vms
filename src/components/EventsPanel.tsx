import { useState } from 'react'
import { type CaptureEvent, useCaptureEvents } from '../eventStore'
import { api } from '../services/api'

interface Props {
  onClose: () => void
}

function formatTime(ms: number): string {
  const d = new Date(ms)
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function EventsPanel({ onClose }: Props) {
  const events = useCaptureEvents()
  const [open, setOpen] = useState<CaptureEvent | null>(null)
  const [folderError, setFolderError] = useState(false)

  const openFolder = () => {
    setFolderError(false)
    api.openCapturesFolder().catch(() => setFolderError(true))
  }

  return (
    <div className="events-panel">
      <div className="events-panel-header">
        <strong>Eventos recentes</strong>
        <span className="count">{events.length}</span>
        <span className="spacer" />
        {folderError && <span className="error">Não foi possível abrir a pasta</span>}
        <button onClick={openFolder}>Abrir pasta das fotos</button>
        <button className="icon-btn" title="Fechar" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="events-strip">
        {events.length === 0 && <p className="muted events-empty">Nenhum rosto capturado ainda.</p>}
        {events.map((e) => (
          <button key={e.id} className="event-card" onClick={() => setOpen(e)}>
            <img src={e.thumbnail} alt="" />
            <span className="event-meta">
              <strong>{e.cameraName}</strong>
              {formatTime(e.time)}
            </span>
          </button>
        ))}
      </div>

      {open && (
        <div className="lightbox" onClick={() => setOpen(null)}>
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()}>
            <img src={open.thumbnail} alt="" />
            <div className="lightbox-info">
              <strong>{open.cameraName}</strong>
              <span>{new Date(open.time).toLocaleString('pt-BR')}</span>
            </div>
            <button className="icon-btn lightbox-close" title="Fechar" onClick={() => setOpen(null)}>
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
