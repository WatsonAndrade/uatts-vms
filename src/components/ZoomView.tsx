import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'

interface View {
  k: number
  tx: number
  ty: number
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

interface Drag {
  mode: 'select' | 'pan'
  x0: number
  y0: number
  view0: View
}

const IDENTITY: View = { k: 1, tx: 0, ty: 0 }
const MAX_ZOOM = 20
const MIN_SELECTION_PX = 20

function clampView(view: View, width: number, height: number): View {
  const k = Math.min(MAX_ZOOM, Math.max(1, view.k))
  return {
    k,
    tx: Math.min(0, Math.max(width - width * k, view.tx)),
    ty: Math.min(0, Math.max(height - height * k, view.ty)),
  }
}

// Botão esquerdo seleciona a área a ampliar, direito arrasta a imagem, duplo clique desfaz.
export function ZoomView({ children, filter }: { children: ReactNode; filter?: string }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [view, setView] = useState<View>(IDENTITY)
  const [selection, setSelection] = useState<Rect | null>(null)

  const size = () => {
    const box = boxRef.current
    return { w: box?.clientWidth ?? 1, h: box?.clientHeight ?? 1 }
  }

  const point = (e: PointerEvent) => {
    const rect = boxRef.current?.getBoundingClientRect()
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) }
  }

  // A posição em px deixa de valer quando o player muda de tamanho.
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const observer = new ResizeObserver(() => setView(IDENTITY))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  const zoomTo = (area: Rect) => {
    const { w, h } = size()
    const k = view.k * Math.min(w / area.w, h / area.h)
    // Centro da área, em coordenadas do vídeo sem zoom.
    const cx = (area.x + area.w / 2 - view.tx) / view.k
    const cy = (area.y + area.h / 2 - view.ty) / view.k
    const next = Math.min(MAX_ZOOM, k)
    setView(clampView({ k: next, tx: w / 2 - cx * next, ty: h / 2 - cy * next }, w, h))
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return
    const { x, y } = point(e)
    drag.current = { mode: e.button === 0 ? 'select' : 'pan', x0: x, y0: y, view0: view }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const { x, y } = point(e)
    if (d.mode === 'select') {
      setSelection({ x: Math.min(x, d.x0), y: Math.min(y, d.y0), w: Math.abs(x - d.x0), h: Math.abs(y - d.y0) })
    } else {
      const { w, h } = size()
      setView(clampView({ ...d.view0, tx: d.view0.tx + x - d.x0, ty: d.view0.ty + y - d.y0 }, w, h))
    }
  }

  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    if (d?.mode === 'select' && selection && selection.w >= MIN_SELECTION_PX && selection.h >= MIN_SELECTION_PX) {
      zoomTo(selection)
    }
    setSelection(null)
  }

  const zoomed = view.k > 1.001

  return (
    <div
      ref={boxRef}
      className={`zoom-box${zoomed ? ' is-zoomed' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => setView(IDENTITY)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="zoom-content"
        style={{
          transform: zoomed ? `translate(${view.tx}px, ${view.ty}px) scale(${view.k})` : 'none',
          filter,
        }}
      >
        {children}
      </div>

      {selection && (
        <div
          className="zoom-selection"
          style={{ left: selection.x, top: selection.y, width: selection.w, height: selection.h }}
        />
      )}

      {zoomed && (
        <button
          className="zoom-reset"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={() => setView(IDENTITY)}
        >
          {view.k.toFixed(1)}× · Redefinir
        </button>
      )}
    </div>
  )
}
