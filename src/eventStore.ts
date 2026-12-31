import { useSyncExternalStore } from 'react'

export interface CaptureEvent {
  id: string
  cameraId: string
  cameraName: string
  time: number
  thumbnail: string
}

const MAX_EVENTS = 40
let events: CaptureEvent[] = []
const listeners = new Set<() => void>()

// Só em memória: fechar o app esvazia a lista, mas as fotos continuam no disco.
export function addCaptureEvent(event: Omit<CaptureEvent, 'id'>): void {
  events = [{ id: crypto.randomUUID(), ...event }, ...events].slice(0, MAX_EVENTS)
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
