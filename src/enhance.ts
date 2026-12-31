import { type RefObject, useEffect, useState } from 'react'

export type EnhanceMode = 'auto' | 'normal' | 'sharp' | 'night' | 'fog' | 'manual'

export interface Values {
  brightness: number
  contrast: number
  saturate: number
  /** 0 = sem nitidez; 1–3 = níveis do filtro SVG. */
  sharp: number
}

export interface EnhanceSettings {
  mode: EnhanceMode
  manual: Values
}

export const MODES: { id: EnhanceMode; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'normal', label: 'Normal' },
  { id: 'sharp', label: 'Nítido' },
  { id: 'night', label: 'Noite' },
  { id: 'fog', label: 'Neblina' },
  { id: 'manual', label: 'Manual' },
]

export const NEUTRAL: Values = { brightness: 1, contrast: 1, saturate: 1, sharp: 0 }

const PRESETS: Record<Exclude<EnhanceMode, 'auto' | 'manual'>, Values> = {
  normal: NEUTRAL,
  sharp: { brightness: 1, contrast: 1.05, saturate: 1.05, sharp: 2 },
  night: { brightness: 1.5, contrast: 1.15, saturate: 1.1, sharp: 1 },
  fog: { brightness: 1.05, contrast: 1.4, saturate: 1.1, sharp: 1 },
}

const DEFAULTS: EnhanceSettings = { mode: 'auto', manual: { ...NEUTRAL, sharp: 1 } }
const key = (sessionId: string) => `uattsvms.enhance.${sessionId}`

export function loadEnhance(sessionId: string): EnhanceSettings {
  try {
    const raw = localStorage.getItem(key(sessionId))
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<EnhanceSettings>) }
  } catch {
    // sem preferência salva, usa o padrão
  }
  return DEFAULTS
}

export function saveEnhance(sessionId: string, settings: EnhanceSettings) {
  try {
    localStorage.setItem(key(sessionId), JSON.stringify(settings))
  } catch {
    // não salvar a preferência não atrapalha o uso
  }
}

export function valuesFor(settings: EnhanceSettings, auto: Values): Values {
  if (settings.mode === 'auto') return auto
  if (settings.mode === 'manual') return settings.manual
  return PRESETS[settings.mode]
}

export function filterFor(v: Values): string {
  const parts = [`brightness(${v.brightness.toFixed(2)})`, `contrast(${v.contrast.toFixed(2)})`, `saturate(${v.saturate.toFixed(2)})`]
  const level = Math.round(v.sharp)
  if (level > 0) parts.push(`url(#uvms-sharp-${Math.min(3, level)})`)
  return parts.join(' ')
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const SAMPLE_W = 32
const SAMPLE_H = 18
const TARGET_LUMA = 0.42
const TARGET_CONTRAST = 0.2
const SMOOTHING = 0.2 // por segundo: evita piscar quando alguém passa na frente

export function useAutoEnhance(rootRef: RefObject<HTMLElement | null>, enabled: boolean): Values {
  const [values, setValues] = useState<Values>(NEUTRAL)

  useEffect(() => {
    if (!enabled) {
      setValues(NEUTRAL)
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = SAMPLE_W
    canvas.height = SAMPLE_H
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    let current = { ...NEUTRAL }

    const timer = setInterval(() => {
      const video = rootRef.current?.querySelector<HTMLVideoElement>('video:not(.dvr-video)')
      if (!video || !video.videoWidth) return
      try {
        ctx.drawImage(video, 0, 0, SAMPLE_W, SAMPLE_H)
        const data = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data
        const lumas: number[] = []
        for (let i = 0; i < data.length; i += 4) {
          lumas.push((0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255)
        }
        const mean = lumas.reduce((a, b) => a + b, 0) / lumas.length
        const sd = Math.sqrt(lumas.reduce((a, b) => a + (b - mean) ** 2, 0) / lumas.length)

        const brightness = clamp(TARGET_LUMA / Math.max(mean, 0.05), 0.85, 1.9)
        const contrast = sd < TARGET_CONTRAST ? clamp(TARGET_CONTRAST / Math.max(sd, 0.05), 1, 1.5) : 1
        // Muito clareado = cena escura e ruidosa: nitidez só amplificaria o ruído.
        const target: Values = { brightness, contrast, saturate: 1.05, sharp: brightness > 1.4 ? 0 : 1 }

        current = {
          brightness: current.brightness + (target.brightness - current.brightness) * SMOOTHING,
          contrast: current.contrast + (target.contrast - current.contrast) * SMOOTHING,
          saturate: target.saturate,
          sharp: target.sharp,
        }
        setValues((prev) =>
          Math.abs(prev.brightness - current.brightness) < 0.01 &&
          Math.abs(prev.contrast - current.contrast) < 0.01 &&
          prev.sharp === current.sharp
            ? prev
            : { ...current },
        )
      } catch {
        // quadro ainda indisponível
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [enabled, rootRef])

  return values
}
