import type { PersonBox } from './person'
import type { Preset } from './types'

export type Axis = 'x' | 'y'

/** Quanto a pessoa está fora do ponto desejado, em fração do quadro. Positivo: direita e cima. */
export type Offset = Record<Axis, number>

/** Quantos ms de movimento a câmera leva para andar um quadro inteiro, em cada eixo. */
export type Pace = Record<Axis, number>

export interface Nudge {
  axis: Axis
  direction: 1 | -1
  ms: number
}

export type FollowStatus = 'searching' | 'following' | 'paused' | 'stuck'

export interface FollowSettings {
  enabled: boolean
  /** Posição salva para onde voltar quando a pessoa some. */
  home: string
}

export const START_PACE: Pace = { x: 1500, y: 1500 }
const MIN_PACE = 300
const MAX_PACE = 8000
// Folga: sem ela a câmera ficaria corrigindo o tempo todo.
const TOLERANCE = 0.15
// Para no caminho em vez de passar do ponto: o próximo toque completa.
const CAUTION = 0.8
const MIN_NUDGE_MS = 80
const MAX_NUDGE_MS = 1200
const MIN_PROGRESS = 0.03
// Além de meio quadro não sobra imagem em comum para medir o quanto a câmera virou.
const MAX_MEASURABLE = 0.4
// Mira a cabeça, um pouco acima do meio do quadro, para o rosto aparecer.
const HEAD = 0.12
const AIM_Y = 0.38
const PAUSE_MS = 60_000

export function offsetOf(person: PersonBox, frameWidth: number, frameHeight: number): Offset {
  return {
    x: (person.x + person.width / 2) / frameWidth - 0.5,
    y: AIM_Y - (person.y + person.height * HEAD) / frameHeight,
  }
}

/** Um eixo por vez, o mais fora do lugar, para dar para medir quanto cada toque andou. */
export function planNudge(offset: Offset, pace: Pace): Nudge | null {
  const axis: Axis = Math.abs(offset.x) >= Math.abs(offset.y) ? 'x' : 'y'
  const distance = Math.abs(offset[axis])
  if (distance <= TOLERANCE) return null
  const ms = Math.round(Math.min(MAX_NUDGE_MS, Math.max(MIN_NUDGE_MS, distance * pace[axis] * CAUTION)))
  return { axis, direction: offset[axis] > 0 ? 1 : -1, ms }
}

export type NudgeResult = 'moved' | 'stalled' | 'wrongWay'

/** Aprende a velocidade da câmera, e se ela foi para o lado certo, com o quanto virou no último toque. */
export function learnNudge(pace: Pace, nudge: Nudge, travel: Offset): { pace: Pace; result: NudgeResult } {
  const { axis, direction, ms } = nudge
  const progress = travel[axis] * direction
  const hasMoved = Math.abs(progress) >= MIN_PROGRESS
  const measured = hasMoved ? (pace[axis] + ms / Math.abs(progress)) / 2 : pace[axis] * 1.3
  const nextPace = { ...pace, [axis]: Math.min(MAX_PACE, Math.max(MIN_PACE, measured)) }
  if (!hasMoved) return { pace: nextPace, result: 'stalled' }
  return { pace: nextPace, result: progress > 0 ? 'moved' : 'wrongWay' }
}

/** Desfaz o toque que foi para o lado errado e anda o que ele deveria ter andado. */
export function redoNudge(nudge: Nudge, pace: Pace): Nudge {
  return { ...nudge, ms: Math.round(Math.min(MAX_NUDGE_MS, nudge.ms * 2, pace[nudge.axis] * MAX_MEASURABLE)) }
}

/** Entre várias pessoas, continua com a mesma; sem ninguém ainda, fica com a maior. */
export function pickPerson(people: PersonBox[], last: PersonBox | null): PersonBox | null {
  const centerX = (p: PersonBox) => p.x + p.width / 2
  const centerY = (p: PersonBox) => p.y + p.height / 2
  const rank = (p: PersonBox) =>
    last ? Math.hypot(centerX(p) - centerX(last), centerY(p) - centerY(last)) : -p.width * p.height
  return people.reduce<PersonBox | null>((best, p) => (best && rank(best) <= rank(p) ? best : p), null)
}

/** Se a posição escolhida foi apagada, vale a primeira salva. Vazio: não voltar. */
export function homeOf(home: string, presets: Preset[]): string {
  if (!home || presets.some((p) => p.token === home)) return home
  return presets[0]?.token ?? ''
}

const pausedUntil = new Map<string, number>()

/** Quem mexe na câmera à mão tem preferência. */
export function pauseFollow(cameraId: string): void {
  pausedUntil.set(cameraId, Date.now() + PAUSE_MS)
}

export function resumeFollow(cameraId: string): void {
  pausedUntil.delete(cameraId)
}

export function isFollowPaused(cameraId: string): boolean {
  return Date.now() < (pausedUntil.get(cameraId) ?? 0)
}

const key = (cameraId: string) => `follow:${cameraId}`

export function loadFollow(cameraId: string): FollowSettings {
  try {
    const { enabled, home } = JSON.parse(localStorage.getItem(key(cameraId)) ?? '{}') as Partial<FollowSettings>
    return { enabled: enabled === true, home: home ?? '' }
  } catch {
    return { enabled: false, home: '' }
  }
}

export function saveFollow(cameraId: string, settings: FollowSettings): void {
  try {
    localStorage.setItem(key(cameraId), JSON.stringify(settings))
  } catch {
    // não salvar a preferência não atrapalha o uso
  }
}

/** Em alguns modelos "direita" vira a câmera para a esquerda. */
export type Reversed = Record<Axis, boolean>

const reversedNow = new Map<string, Reversed>()

const reversedKey = (cameraId: string) => `follow-reversed:${cameraId}`

function loadReversed(cameraId: string): Reversed {
  try {
    const { x, y } = JSON.parse(localStorage.getItem(reversedKey(cameraId)) ?? '{}') as Partial<Reversed>
    return { x: x === true, y: y === true }
  } catch {
    return { x: false, y: false }
  }
}

export function getReversed(cameraId: string): Reversed {
  return reversedNow.get(cameraId) ?? loadReversed(cameraId)
}

/** Vale até fechar o app; `saveReversed` guarda. */
export function setReversed(cameraId: string, axis: Axis, isReversed: boolean): void {
  reversedNow.set(cameraId, { ...getReversed(cameraId), [axis]: isReversed })
}

export function saveReversed(cameraId: string, axis: Axis, isReversed: boolean): void {
  setReversed(cameraId, axis, isReversed)
  try {
    // Só este eixo: o outro pode estar invertido na memória sem confirmação.
    localStorage.setItem(reversedKey(cameraId), JSON.stringify({ ...loadReversed(cameraId), [axis]: isReversed }))
  } catch {
    // sem salvar, o app aprende de novo na próxima vez
  }
}
