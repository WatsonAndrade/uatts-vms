import { useSyncExternalStore } from 'react'

const KEY = 'uattsvms.photos'
const OFF = 'off'

let isOn = load()
const listeners = new Set<() => void>()

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== OFF
  } catch {
    return true
  }
}

export function arePhotosOn(): boolean {
  return isOn
}

export function setPhotosOn(next: boolean): void {
  isOn = next
  try {
    localStorage.setItem(KEY, next ? 'on' : OFF)
  } catch {
    // sem gravar, a escolha vale até fechar o app
  }
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Fotos salvas sozinhas quando alguém aparece. O botão da câmera não depende disto. */
export function usePhotosOn(): boolean {
  return useSyncExternalStore(subscribe, arePhotosOn)
}
