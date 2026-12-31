import { api } from '../services/api'
import type { UpdateState } from '../types'

interface Props {
  update: UpdateState
}

/** Só aparece quando há versão nova. */
export function UpdateButton({ update }: Props) {
  if (update.status === 'downloading') return <span className="tool update-progress">Baixando atualização… {update.percent}%</span>
  if (update.status === 'installing') return <span className="tool update-progress">Instalando, o app vai reabrir…</span>
  if (update.status !== 'available') return null
  return (
    <button
      className="tool update"
      title={update.error || 'Baixa, instala e reabre o app. O vídeo e o histórico param durante a troca.'}
      onClick={() => api.installUpdate()}
    >
      {update.error ? 'Tentar atualizar de novo' : `Atualizar para ${update.version}`}
    </button>
  )
}

export function VersionInfo({ update }: Props) {
  return (
    <footer className="version">
      <span>Versão {update.current}</span>
      {update.status === 'latest' && <span>É a mais nova.</span>}
      {update.error && <span className="error">{update.error}</span>}
      <button disabled={update.status !== 'idle' && update.status !== 'latest'} onClick={() => api.checkUpdate()}>
        {update.status === 'checking' ? 'Procurando…' : 'Procurar atualização'}
      </button>
    </footer>
  )
}
