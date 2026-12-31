import { useSyncExternalStore } from 'react'

export interface CaptureEvent {
  id: string
  cameraId: string
  cameraName: string
  time: number
  /** Endereços blob: das imagens. */
  photo: string
  thumbnail: string
}

const MAX_EVENTS = 40
let events: CaptureEvent[] = []
const listeners = new Set<() => void>()

// Só em memória: fechar o app esvazia a lista, mas as fotos continuam no disco.
export function addCaptureEvent(
  event: Omit<CaptureEvent, 'id' | 'photo' | 'thumbnail'>,
  photo: Blob,
  thumbnail: Blob,
): void {
  const added = {
    ...event,
    id: crypto.randomUUID(),
    photo: URL.createObjectURL(photo),
    thumbnail: URL.createObjectURL(thumbnail),
  }
  const all = [added, ...events]
  events = all.slice(0, MAX_EVENTS)
  // Sem isto as fotos que saíram da lista continuariam na memória.
  all.slice(MAX_EVENTS).forEach((old) => {
    URL.revokeObjectURL(old.photo)
    URL.revokeObjectURL(old.thumbnail)
  })
  listeners.forEach((l) => l())
}

export function setEventThumbnail(cameraId: string, time: number, thumbnail: Blob): void {
  events = events.map((event) => {
    if (event.cameraId !== cameraId || event.time !== time) return event
    URL.revokeObjectURL(event.thumbnail)
    return { ...event, thumbnail: URL.createObjectURL(thumbnail) }
  })
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot(): CaptureEvent[] {
  return events
}

export function useCaptureEvents(): CaptureEvent[] {
  return useSyncExternalStore(subscribe, getSnapshot)
}
