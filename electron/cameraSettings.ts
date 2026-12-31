import type { CameraConfig, Json } from './dvrip'

// Ajustes que ficam gravados na própria câmera iCSee.
// Campos e valores: manual de github.com/dbuezas/icsee-ptz (MIT).

export interface CameraSetting {
  key: string
  value: string
  options: string[]
}

interface Definition {
  key: string
  config: string
  field: string
  options: string[]
  /** Só existe em câmeras que declaram esta função. */
  ability?: string
}

const TOGGLE = ['0', '1']
const PARAM = 'Camera.Param.[0]'
const MOTION = 'Detect.MotionDetect.[0]'
const TRACK = 'Detect.DetectTrack'
const TRACK_ABILITY = 'SupportDetectTrack'
const WHITE_LIGHT_ABILITY = 'SupportCameraWhiteLight'
const WHITE_LIGHT_MODES = ['3', '4', '5']

const DEFINITIONS: Definition[] = [
  { key: 'dayNight', config: PARAM, field: 'DayNightColor', options: ['0', '1', '2'] },
  { key: 'nightNoise', config: PARAM, field: 'Night_nfLevel', options: ['0', '1', '2', '3', '4', '5'] },
  { key: 'backlight', config: PARAM, field: 'BLCMode', options: TOGGLE },
  { key: 'flip', config: PARAM, field: 'PictureFlip', options: TOGGLE },
  { key: 'mirror', config: PARAM, field: 'PictureMirror', options: TOGGLE },
  { key: 'motionDetect', config: MOTION, field: 'Enable', options: TOGGLE },
  { key: 'motionLevel', config: MOTION, field: 'Level', options: ['1', '2', '3', '4', '5', '6'] },
  { key: 'humanDetect', config: 'Detect.HumanDetection.[0]', field: 'Enable', options: TOGGLE },
  { key: 'track', config: TRACK, field: 'Enable', options: TOGGLE, ability: TRACK_ABILITY },
  { key: 'trackLevel', config: TRACK, field: 'Sensitivity', options: ['0', '1', '2'], ability: TRACK_ABILITY },
  { key: 'trackReturn', config: TRACK, field: 'ReturnTime', options: ['10', '30', '60', '300'], ability: TRACK_ABILITY },
]

const HEX_RE = /^0x[0-9a-f]+$/i

// Conforme o campo, a câmera usa true/false, número ou texto hexadecimal.
function decode(raw: unknown): string | null {
  if (typeof raw === 'boolean') return raw ? '1' : '0'
  if (typeof raw === 'number') return String(raw)
  return typeof raw === 'string' && HEX_RE.test(raw) ? String(parseInt(raw, 16)) : null
}

function encode(value: string, raw: unknown): unknown {
  if (typeof raw === 'boolean') return value === '1'
  if (typeof raw === 'number') return Number(value)
  return `0x${Number(value).toString(16).toUpperCase().padStart(8, '0')}`
}

async function readAbilities(camera: CameraConfig): Promise<(name: string) => boolean> {
  const functions = (await camera.ability('SystemFunction'))?.OtherFunction as Json | undefined
  return (name) => functions?.[name] === true
}

function toSetting(
  { key, field, options, ability }: Definition,
  config: Json | null,
  hasAbility: (name: string) => boolean,
): CameraSetting | null {
  const value = decode(config?.[field])
  if (value === null || (ability && !hasAbility(ability))) return null
  const extra = key === 'dayNight' && hasAbility(WHITE_LIGHT_ABILITY) ? WHITE_LIGHT_MODES : []
  const all = [...new Set([...options, ...extra, value])]
  return { key, value, options: all.sort((a, b) => Number(a) - Number(b)) }
}

export async function readSettings(camera: CameraConfig): Promise<CameraSetting[]> {
  const hasAbility = await readAbilities(camera)
  const configs = new Map<string, Json | null>()
  for (const name of new Set(DEFINITIONS.map((d) => d.config))) configs.set(name, await camera.read(name))
  return DEFINITIONS.flatMap((d) => toSetting(d, configs.get(d.config) ?? null, hasAbility) ?? [])
}

const changes = new WeakMap<CameraConfig, Promise<unknown>>()

// Uma mudança por vez: cada uma regrava o bloco inteiro e desfaria a outra.
export function changeSetting(camera: CameraConfig, key: string, value: string): Promise<CameraSetting[]> {
  const result = (changes.get(camera) ?? Promise.resolve()).then(() => applyChange(camera, key, value))
  changes.set(camera, result.catch(() => undefined))
  return result
}

// Devolve todos os ajustes relidos: mudar um deles pode fazer a câmera mudar outros.
async function applyChange(camera: CameraConfig, key: string, value: string): Promise<CameraSetting[]> {
  const definition = DEFINITIONS.find((d) => d.key === key)
  if (!definition) throw new Error('Ajuste inválido')
  const { config, field } = definition
  const current = await camera.read(config)
  const setting = toSetting(definition, current, await readAbilities(camera))
  if (!current || !setting?.options.includes(value)) throw new Error('Ajuste inválido')
  await camera.write(config, { ...current, [field]: encode(value, current[field]) })
  // Alguns modelos respondem que aceitaram e ignoram a mudança.
  const applied = decode((await camera.read(config))?.[field])
  if (applied !== value) throw new Error('A câmera manteve o valor anterior: este modelo não deixa mudar esse ajuste.')
  return readSettings(camera)
}
