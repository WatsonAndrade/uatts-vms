interface Props {
  total: number
  /** Segundos desde o início do histórico, como `total` e `markers`. */
  position: number
  live: boolean
  paused: boolean
  onSeek: (position: number) => void
  onTogglePause: () => void
  onGoLive: () => void
  hasAudio: boolean
  muted: boolean
  onToggleMute: () => void
  onSave: () => void
  saveMessage: string
  saving: boolean
  markers: number[]
}

function formatBehind(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `-${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function DvrBar({
  total,
  position,
  live,
  paused,
  onSeek,
  onTogglePause,
  onGoLive,
  hasAudio,
  muted,
  onToggleMute,
  onSave,
  saveMessage,
  saving,
  markers,
}: Props) {
  return (
    <div className={`dvr${live ? '' : ' in-history'}`} onPointerDown={(e) => e.stopPropagation()}>
      {!live && (
        <button className="dvr-btn" title={paused ? 'Reproduzir' : 'Pausar'} onClick={onTogglePause}>
          {paused ? '▶' : '❚❚'}
        </button>
      )}
      <div className="dvr-track">
        <input
          className="dvr-slider"
          type="range"
          min={0}
          max={Math.max(total, 1)}
          step={0.5}
          value={live ? total : position}
          disabled={total < 1}
          onChange={(e) => onSeek(Number(e.target.value))}
        />
        <div className="dvr-markers">
          {markers.map((m, i) => (
            <span key={i} className="dvr-marker" style={{ left: `${(m / Math.max(total, 1)) * 100}%` }} />
          ))}
        </div>
      </div>
      {hasAudio && (
        <button className="dvr-btn" title={muted ? 'Ligar o som' : 'Silenciar'} onClick={onToggleMute}>
          {muted ? '🔇' : '🔊'}
        </button>
      )}
      {saveMessage && <span className="dvr-save-msg">{saveMessage}</span>}
      <span className="dvr-time">{live ? 'ao vivo' : formatBehind(total - position)}</span>
      <button
        className="dvr-btn"
        title="Salvar o histórico (até 5 min) em arquivo MP4"
        disabled={saving || total < 1}
        onClick={onSave}
      >
        Salvar
      </button>
      <button className={`dvr-btn live-btn${live ? ' on' : ''}`} disabled={live} onClick={onGoLive}>
        AO VIVO
      </button>
    </div>
  )
}
