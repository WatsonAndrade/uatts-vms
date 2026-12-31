import type { HistorySegment } from './types'

export function totalSeconds(segments: HistorySegment[]): number {
  return segments.reduce((sum, s) => sum + s.seconds, 0)
}

/** Trecho que contém a posição da barra, e onde ela cai dentro dele. */
export function segmentAt(segments: HistorySegment[], position: number): { id: number; offset: number } | null {
  let start = 0
  for (const [i, segment] of segments.entries()) {
    if (position < start + segment.seconds || i === segments.length - 1) {
      return { id: segment.id, offset: Math.min(segment.seconds, Math.max(0, position - start)) }
    }
    start += segment.seconds
  }
  return null
}

/** Os ids só crescem; entre um e outro pode haver trechos já apagados. */
export function nextSegment(segments: HistorySegment[], id: number): HistorySegment | undefined {
  return segments.find((s) => s.id > id)
}

export function positionOf(segments: HistorySegment[], id: number | null, offset: number): number {
  const index = segments.findIndex((s) => s.id === id)
  return index < 0 ? 0 : totalSeconds(segments.slice(0, index)) + offset
}

/** Posição na barra de um horário; null = antes do histórico. */
export function positionAt(segments: HistorySegment[], time: number): number | null {
  const segment = segments.filter((s) => s.startedAt <= time).at(-1)
  if (!segment) return null
  return positionOf(segments, segment.id, Math.min(segment.seconds, (time - segment.startedAt) / 1000))
}
