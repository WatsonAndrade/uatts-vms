import { useEffect, useRef } from 'react'
import { getReversed, pauseFollow } from '../follow'
import { api } from '../services/api'

interface Props {
  cameraId: string
  profileToken: string
  onError: (message: string) => void
}

const SPEED = 0.5

interface Move {
  label: string
  area: 'up' | 'down' | 'left' | 'right'
  x: number
  y: number
  zoom: number
}

const MOVES: Move[] = [
  { label: 'Cima', area: 'up', x: 0, y: SPEED, zoom: 0 },
  { label: 'Esquerda', area: 'left', x: -SPEED, y: 0, zoom: 0 },
  { label: 'Direita', area: 'right', x: SPEED, y: 0, zoom: 0 },
  { label: 'Baixo', area: 'down', x: 0, y: -SPEED, zoom: 0 },
]

const ROTATION: Record<Move['area'], number> = { up: 0, right: 90, down: 180, left: 270 }

function Icon({ area }: { area: Move['area'] }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="M6 15l6-6 6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={`rotate(${ROTATION[area]} 12 12)`}
      />
    </svg>
  )
}

export function PtzPad({ cameraId, profileToken, onError }: Props) {
  const moving = useRef(false)

  // O controle pode sumir da tela com o botão ainda pressionado.
  useEffect(
    () => () => {
      if (moving.current) api.ptzStop(cameraId, profileToken).catch(() => undefined)
    },
    [cameraId, profileToken],
  )

  const start = (m: Move) => {
    moving.current = true
    pauseFollow(cameraId)
    onError('')
    const reversed = getReversed(cameraId)
    api
      .ptzMove(cameraId, profileToken, reversed.x ? -m.x : m.x, reversed.y ? -m.y : m.y, m.zoom)
      .catch((e: Error) => onError(e.message))
  }

  // pointerleave também dispara ao soltar o botão e ao só passar o mouse.
  const stop = () => {
    if (!moving.current) return
    moving.current = false
    pauseFollow(cameraId)
    api.ptzStop(cameraId, profileToken).catch((e: Error) => onError(e.message))
  }

  const button = (m: Move) => (
    <button
      key={m.area}
      className={`ptz-btn ptz-${m.area}`}
      title={m.label}
      aria-label={m.label}
      onPointerDown={() => start(m)}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
    >
      <Icon area={m.area} />
    </button>
  )

  return (
    <div className="ptz">
      <div className="ptz-pad">
        <span className="ptz-center" />
        {MOVES.map(button)}
      </div>
    </div>
  )
}
