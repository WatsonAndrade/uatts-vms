import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { pauseFollow } from '../follow'
import { api } from '../services/api'
import { Icon } from './Icon'
import type { Preset } from '../types'

interface Props {
  cameraId: string
  profileToken: string
  onError: (message: string) => void
}

const MAX_NAME = 30

export function PtzPresets({ cameraId, profileToken, onError }: Props) {
  const [presets, setPresets] = useState<Preset[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [name, setName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let cancelled = false
    api
      .presets(cameraId)
      .then((saved) => !cancelled && setPresets(saved))
      .catch((e: Error) => !cancelled && onError(e.message))
    return () => {
      cancelled = true
    }
  }, [cameraId])

  const close = () => {
    setIsOpen(false)
    setName(null)
  }

  useEffect(() => {
    if (!isOpen) return
    const onClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [isOpen])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !isOpen) return
    close()
    triggerRef.current?.focus()
  }

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    onError('')
    try {
      await action()
    } catch (e) {
      onError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const goTo = (preset: Preset) => {
    close()
    pauseFollow(cameraId)
    void run(() => api.goToPreset(cameraId, profileToken, preset.token))
  }

  const remove = (preset: Preset) =>
    run(async () => setPresets(await api.removePreset(cameraId, profileToken, preset.token)))

  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      setPresets(await api.savePreset(cameraId, profileToken, name ?? ''))
      setName(null)
    })
  }

  return (
    <div className="ptz-presets" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        className="ptz-btn ptz-presets-toggle"
        title="Posições salvas"
        aria-label="Posições salvas"
        aria-expanded={isOpen}
        onClick={() => (isOpen ? close() : setIsOpen(true))}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" strokeLinejoin="round" />
          <circle cx="12" cy="10" r="2.4" />
        </svg>
      </button>
      {isOpen && (
        <div className="ptz-presets-menu" role="group" aria-label="Posições salvas">
          {presets.map((p) => (
            <div key={p.token} className="ptz-preset">
              <button title={`Ir para ${p.name}`} disabled={busy} onClick={() => goTo(p)}>
                {p.name}
              </button>
              <button aria-label={`Apagar posição ${p.name}`} title="Apagar" disabled={busy} onClick={() => remove(p)}>
                <Icon name="close" />
              </button>
            </div>
          ))}
          {name === null ? (
            <button className="ptz-preset-add" title="Guarda para onde a câmera aponta agora" onClick={() => setName('')}>
              Salvar posição atual
            </button>
          ) : (
            <form className="ptz-preset" onSubmit={save}>
              <input
                autoFocus
                placeholder="Nome, ex.: Portão"
                aria-label="Nome da posição"
                maxLength={MAX_NAME}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button type="submit" disabled={busy || !name.trim()}>
                Salvar
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
