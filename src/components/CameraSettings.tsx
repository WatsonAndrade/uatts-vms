import { useEffect, useState } from 'react'
import { api } from '../services/api'
import type { CameraSetting } from '../types'
import { Icon } from './Icon'
import { Slider } from './Slider'

interface Props {
  cameraId: string
  onClose: () => void
}

interface Field {
  key: string
  label: string
  options?: Record<string, string>
  ruler?: Ruler
}

interface RulerEnd {
  title: string
  good: string
  bad: string
}

interface Ruler {
  low: RulerEnd
  high: RulerEnd
  format: (value: string) => string
}

const TOGGLE = { 0: 'Desligado', 1: 'Ligado' }

const GROUPS: { title: string; fields: Field[] }[] = [
  {
    title: 'Imagem',
    fields: [
      {
        key: 'bitrate',
        label: 'Detalhe do vídeo (bitrate)',
        ruler: {
          low: { title: 'Mais leve', good: 'trava menos no Wi-Fi', bad: 'imagem borrada e quadriculada' },
          high: { title: 'Mais detalhe', good: 'imagem mais limpa', bad: 'usa mais rede e pode travar' },
          format: (value) => `${Number(value).toLocaleString('pt-BR')} kbps`,
        },
      },
      {
        key: 'exposure',
        label: 'Tempo máximo de exposição',
        ruler: {
          low: { title: 'Curto', good: 'quem anda sai sem rastro', bad: 'escurece à noite' },
          high: { title: 'Longo', good: 'clareia à noite', bad: 'quem anda sai borrado' },
          format: (value) => `1/${Math.round(1_000_000 / Number(value))} s`,
        },
      },
      {
        key: 'sharpness',
        label: 'Nitidez',
        ruler: {
          low: { title: 'Suave', good: 'menos chuvisco', bad: 'contornos apagados' },
          high: { title: 'Forte', good: 'contornos definidos', bad: 'mais chuvisco à noite' },
          format: (value) => value,
        },
      },
      { key: 'wdr', label: 'Equilibrar claro e escuro (WDR)', options: TOGGLE },
      {
        key: 'wdrLevel',
        label: 'Força do WDR',
        ruler: {
          low: { title: 'Fraco', good: 'cores naturais', bad: 'janela estourada, sombra escura' },
          high: { title: 'Forte', good: 'mostra claro e escuro juntos', bad: 'imagem lavada e com chuvisco' },
          format: (value) => value,
        },
      },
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
    return `${field?.label}: ${field?.options?.[value] ?? field?.ruler?.format(value) ?? value}`
  })
  return labels.length > 0 ? `A câmera também mudou — ${labels.join('; ')}` : ''
}

function EndNote({ end }: { end: RulerEnd }) {
  return (
    <span>
      <strong>{end.title}</strong>
      <span className="ruler-good"><Icon name="check" />
        {end.good}</span>
      <span className="ruler-bad"><Icon name="close" />
        {end.bad}</span>
    </span>
  )
}

interface RulerRowProps {
  label: string
  ruler: Ruler
  setting: CameraSetting
  busy: boolean
  onChange: (value: string) => void
}

function RulerRow({ label, ruler, setting, busy, onChange }: RulerRowProps) {
  const saved = setting.options.indexOf(setting.value)
  const [index, setIndex] = useState(saved)
  useEffect(() => setIndex(saved), [saved, busy])

  // Só ao soltar: cada valor enviado faz a câmera regravar o ajuste.
  const commit = () => {
    if (!busy && index !== saved) onChange(setting.options[index])
  }

  return (
    <div className="ruler">
      <label>
        <span>{label}</span>
        <output>{ruler.format(setting.options[index])}</output>
        <Slider
          min={0}
          max={setting.options.length - 1}
          value={index}
          disabled={busy}
          aria-valuetext={ruler.format(setting.options[index])}
          onChange={(e) => setIndex(Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
      </label>
      <div className="ruler-ends">
        <EndNote end={ruler.low} />
        <EndNote end={ruler.high} />
      </div>
    </div>
  )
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

  const row = ({ key, label, options, ruler }: Field) => {
    const setting = settings?.find((s) => s.key === key)
    if (!setting) return null
    if (ruler) {
      return (
        <RulerRow key={key} label={label} ruler={ruler} setting={setting} busy={busy} onChange={(value) => change(key, value)} />
      )
    }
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
          <Icon name="close" />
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
