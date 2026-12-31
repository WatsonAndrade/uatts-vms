import { type FormEvent, type KeyboardEvent, useState } from 'react'
import { api } from '../services/api'
import type { CameraIdentity } from '../types'
import { Icon } from './Icon'

interface Props {
  cameraId: string
  identity: CameraIdentity
  realName: string
  host: string
  onRenamed: (identity: CameraIdentity) => void
}

const MAX_ALIAS = 40

/** Dados verdadeiros da câmera e o apelido, dentro do menu do player. */
export function CameraIdentityMenu({ cameraId, identity, realName, host, onRenamed }: Props) {
  const [alias, setAlias] = useState<string | null>(null)
  const [error, setError] = useState('')

  const save = async (e: FormEvent) => {
    e.preventDefault()
    try {
      onRenamed(await api.rename(cameraId, alias ?? ''))
      setAlias(null)
      setError('')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') setAlias(null)
  }

  return (
    <>
      <dl className="camera-identity">
        <dt>Câmera</dt>
        <dd>{realName}</dd>
        <dt>IP</dt>
        <dd>{host}</dd>
        {identity.serial && (
          <>
            <dt>Série</dt>
            <dd>{identity.serial}</dd>
          </>
        )}
      </dl>
      {alias === null ? (
        <button onClick={() => setAlias(identity.alias)}>
          <Icon name="pencil" />
          Renomear
        </button>
      ) : (
        <form className="rename" onSubmit={save} onKeyDown={onKeyDown}>
          <input
            autoFocus
            placeholder={realName}
            aria-label="Nome da câmera no app"
            title="Vazio volta ao nome verdadeiro"
            maxLength={MAX_ALIAS}
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
          />
          <button type="submit">Salvar</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
    </>
  )
}
