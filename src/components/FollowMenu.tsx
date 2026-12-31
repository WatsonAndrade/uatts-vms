import { useEffect, useReducer, useState } from 'react'
import { type FollowSettings, getReversed, homeOf, saveReversed } from '../follow'
import { api } from '../services/api'
import type { Preset } from '../types'

interface Props {
  cameraId: string
  settings: FollowSettings
  onChange: (settings: FollowSettings) => void
}

export function FollowMenu({ cameraId, settings, onChange }: Props) {
  const [presets, setPresets] = useState<Preset[] | null>(null)
  // Lido a cada render: o Seguir pessoa também muda este valor.
  const [, refresh] = useReducer((n: number) => n + 1, 0)

  const changeReversed = (isReversed: boolean) => {
    saveReversed(cameraId, 'x', isReversed)
    refresh()
  }

  useEffect(() => {
    let cancelled = false
    api
      .presets(cameraId)
      .catch(() => [])
      .then((saved) => !cancelled && setPresets(saved))
    return () => {
      cancelled = true
    }
  }, [cameraId])

  const home = homeOf(settings.home, presets ?? [])

  return (
    <div className="follow-menu">
      <label>
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(e) => onChange({ enabled: e.target.checked, home: home || (presets?.[0]?.token ?? '') })}
        />
        Seguir pessoa
      </label>
      {settings.enabled && presets && presets.length > 0 && (
        <label>
          Depois voltar para
          <select value={home} onChange={(e) => onChange({ ...settings, home: e.target.value })}>
            <option value="">Não voltar</option>
            {presets.map((p) => (
              <option key={p.token} value={p.token}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {settings.enabled && presets?.length === 0 && (
        <p className="kebab-note">Salve uma posição no alfinete para a câmera voltar quando a pessoa sair.</p>
      )}
      <label title="Marque se a seta da esquerda vira a câmera para a direita">
        <input type="checkbox" checked={getReversed(cameraId).x} onChange={(e) => changeReversed(e.target.checked)} />
        Inverter esquerda e direita
      </label>
    </div>
  )
}
