import { useEffect, useState } from 'react'
import { api } from '../services/api'
import type { CameraSetting } from '../types'

interface Props {
  cameraId: string
  onClose: () => void
}

interface Field {
  key: string
  label: string
  options?: Record<string, string>
}

const TOGGLE = { 0: 'Desligado', 1: 'Ligado' }

const GROUPS: { title: string; fields: Field[] }[] = [
  {
    title: 'Imagem',
    fields: [
      {
        key: 'dayNight',
        label: 'Dia e noite',
        options: {
          0: 'Automático',
          1: 'Sempre colorido',
          2: 'Preto e branco',
          3: 'Luz branca ao detectar',
          4: 'Luz branca à noite',
          5: 'Infravermelho à noite',
          6: 'Placa de veículo',
        },
      },
      { key: 'nightNoise', label: 'Menos ruído à noite', options: { 0: '0 (nenhum)', 5: '5 (máximo)' } },
      { key: 'backlight', label: 'Compensar contraluz', options: TOGGLE },
      { key: 'flip', label: 'Inverter a imagem', options: TOGGLE },
      { key: 'mirror', label: 'Espelhar', options: TOGGLE },
    ],
  },
  {
    title: 'Detecção',
    fields: [
      { key: 'motionDetect', label: 'Detectar movimento', options: TOGGLE },
      { key: 'motionLevel', label: 'Sensibilidade', options: { 1: '1 (menor)', 6: '6 (maior)' } },
      { key: 'humanDetect', label: 'Detectar pessoa', options: TOGGLE },
    ],
  },
  {
    title: 'Seguir pessoa',
    fields: [
      { key: 'track', label: 'Seguir quem passa', options: TOGGLE },
      { key: 'trackLevel', label: 'Sensibilidade', options: { 0: 'Baixa', 1: 'Média', 2: 'Alta' } },
      {
        key: 'trackReturn',
        label: 'Voltar à posição após',
        options: { 10: '10 s', 30: '30 s', 60: '1 min', 300: '5 min' },
      },
    ],
  },
]

const FIELDS = GROUPS.flatMap((g) => g.fields)

// Um ajuste pode ligar ou desligar outro na câmera, e isso não pode passar despercebido.
function sideEffects(before: CameraSetting[], after: CameraSetting[], changedKey: string): string {
  const changed = after.filter((a) => a.key !== changedKey && before.some((b) => b.key === a.key && b.value !== a.value))
  const labels = changed.map(({ key, value }) => {
    const field = FIELDS.find((f) => f.key === key)
    return `${field?.label}: ${field?.options?.[value] ?? value}`
  })
  return labels.length > 0 ? `A câmera também mudou — ${labels.join('; ')}` : ''
}

export function CameraSettings({ cameraId, onClose }: Props) {
  const [settings, setSettings] = useState<CameraSetting[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let cancelled = false
    api
      .cameraSettings(cameraId)
      .then((loaded) => !cancelled && setSettings(loaded))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [cameraId])

  const change = async (key: string, value: string) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updated = await api.changeCameraSetting(cameraId, key, value)
      setNotice(sideEffects(settings ?? [], updated, key))
      setSettings(updated)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const row = ({ key, label, options }: Field) => {
    const setting = settings?.find((s) => s.key === key)
    if (!setting) return null
    return (
      <label key={key}>
        <span>{label}</span>
        <select value={setting.value} disabled={busy} onChange={(e) => change(key, e.target.value)}>
          {setting.options.map((value) => (
            <option key={value} value={value}>
              {options?.[value] ?? (key === 'trackReturn' ? `${value} s` : value)}
            </option>
          ))}
        </select>
      </label>
    )
  }

  return (
    <section className="cam-settings" aria-label="Ajustes da câmera">
      <header>
        <strong>Ajustes da câmera</strong>
        <button className="icon-btn" aria-label="Fechar ajustes" onClick={onClose}>
          ✕
        </button>
      </header>
      {!settings && !error && <p>Lendo a câmera…</p>}
      {settings?.length === 0 && <p>Este modelo não oferece ajustes.</p>}
      {GROUPS.filter((g) => g.fields.some((f) => settings?.some((s) => s.key === f.key))).map((g) => (
        <fieldset key={g.title}>
          <legend>{g.title}</legend>
          {g.fields.map(row)}
        </fieldset>
      ))}
      {busy && <p role="status">Aplicando…</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  )
}
