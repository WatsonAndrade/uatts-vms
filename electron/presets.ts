import type { PresetAction } from './dvrip'

export interface Preset {
  token: string
  name: string
}

interface PresetCamera {
  isNativeReady: () => boolean
  /** Falso quando a câmera entrou só pelo protocolo nativo. */
  hasOnvif: () => boolean
  native: (action: PresetAction, slot: number) => Promise<void>
  onvif: {
    /** Devolve o identificador que a câmera deu à posição. */
    save: () => Promise<string>
    goTo: (token: string) => Promise<void>
    remove: (token: string) => Promise<void>
  }
}

interface PresetStore {
  read: () => Preset[]
  write: (presets: Preset[]) => void
}

const NATIVE_PREFIX = 'dvrip:'
// Longe das primeiras, que o app iCSee pode já usar, e das que têm função especial no Pelco-D (33 em diante).
const FIRST_SLOT = 20
const MAX_PRESETS = 8
const MAX_NAME = 30

const nativeSlot = (token: string) => (token.startsWith(NATIVE_PREFIX) ? Number(token.slice(NATIVE_PREFIX.length)) : null)

function findPreset(store: PresetStore, token: string): Preset {
  const preset = store.read().find((p) => p.token === token)
  if (!preset) throw new Error('Posição não encontrada')
  return preset
}

async function saveNative(camera: PresetCamera, saved: Preset[]): Promise<string> {
  let slot = FIRST_SLOT
  while (saved.some((p) => nativeSlot(p.token) === slot)) slot++
  await camera.native('SetPreset', slot)
  return `${NATIVE_PREFIX}${slot}`
}

export async function savePosition(camera: PresetCamera, store: PresetStore, name: string): Promise<Preset[]> {
  const cleanName = name.trim().slice(0, MAX_NAME)
  if (!cleanName) throw new Error('Dê um nome para a posição')
  const saved = store.read()
  if (saved.length >= MAX_PRESETS) throw new Error(`Limite de ${MAX_PRESETS} posições: apague uma antes`)
  const token = camera.isNativeReady() ? await saveNative(camera, saved) : await camera.onvif.save()
  store.write([...saved.filter((p) => p.token !== token), { token, name: cleanName }])
  return store.read()
}

export async function goToPosition(camera: PresetCamera, store: PresetStore, token: string): Promise<void> {
  const preset = findPreset(store, token)
  const slot = nativeSlot(preset.token)
  if (slot === null && !camera.hasOnvif()) {
    throw new Error(`"${preset.name}" foi salva por outra porta da câmera. Aponte a câmera e salve a posição de novo.`)
  }
  await (slot === null ? camera.onvif.goTo(preset.token) : camera.native('GotoPreset', slot))
}

export async function removePosition(camera: PresetCamera, store: PresetStore, token: string): Promise<Preset[]> {
  const preset = findPreset(store, token)
  const slot = nativeSlot(preset.token)
  // Se a câmera não responder, sobra nela uma vaga que a próxima posição salva pode reaproveitar.
  await (slot === null ? camera.onvif.remove(preset.token) : camera.native('ClearPreset', slot)).catch(() => undefined)
  store.write(store.read().filter((p) => p.token !== token))
  return store.read()
}
