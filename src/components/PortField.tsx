import { useState } from 'react'

interface Props {
  port: number
  onChange: (port: number) => void
}

const COMMON_PORTS = [
  { port: 8899, label: 'iCSee / XMEye (8899)' },
  { port: 34567, label: 'iCSee sem ONVIF (34567)' },
  { port: 80, label: 'Outras marcas (80)' },
]
const OTHER = 'other'

export function PortField({ port, onChange }: Props) {
  const [isTyping, setIsTyping] = useState(false)
  const isOther = isTyping || !COMMON_PORTS.some((p) => p.port === port)

  // Senão o campo sumiria ao passar por uma porta da lista, como "80" a caminho de "8080".
  const type = (value: string) => {
    setIsTyping(true)
    onChange(Number(value))
  }

  const choose = (value: string) => {
    setIsTyping(value === OTHER)
    if (value !== OTHER) onChange(Number(value))
  }

  return (
    <>
      <select aria-label="Tipo de câmera e porta" value={isOther ? OTHER : port} onChange={(e) => choose(e.target.value)}>
        {COMMON_PORTS.map((p) => (
          <option key={p.port} value={p.port}>
            {p.label}
          </option>
        ))}
        <option value={OTHER}>Outra porta…</option>
      </select>
      {isOther && (
        <input
          type="number"
          min={1}
          max={65535}
          required
          placeholder="Porta"
          aria-label="Porta"
          value={port || ''}
          onChange={(e) => type(e.target.value)}
        />
      )}
    </>
  )
}
