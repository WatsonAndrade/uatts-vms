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
  path: string[]
  options: string[]
  /** Só existe em câmeras que declaram esta função. */
  ability?: string
  /** O campo guarda dois números, e o ajuste é o byte mais baixo. */
  isLowByte?: boolean
}

const TOGGLE = ['0', '1']
const PARAM = 'Camera.Param.[0]'
const PARAM_EX = 'Camera.ParamEx.[0]'
const ENCODE = 'Simplify.Encode'
const COLOR = 'AVEnc.VideoColor.[0]'
const MOTION = 'Detect.MotionDetect.[0]'
const TRACK = 'Detect.DetectTrack'
const TRACK_ABILITY = 'SupportDetectTrack'
const WHITE_LIGHT_ABILITY = 'SupportCameraWhiteLight'
const WHITE_LIGHT_MODES = ['3', '4', '5']

const BITRATES_KBPS = ['512', '1024', '1536', '2048', '3072', '4096', '6144', '8192']
// Múltiplos de 1/120 s, para lâmpadas de 60 Hz não piscarem na imagem.
const EXPOSURES_US = ['8333', '16667', '33333', '66667', '100000']
const SHARPNESS_LEVELS = ['0', '2', '4', '6', '8', '10', '12', '15']

const DEFINITIONS: Definition[] = [
  { key: 'bitrate', config: ENCODE, path: ['0', 'MainFormat', 'Video', 'BitRate'], options: BITRATES_KBPS },
  { key: 'exposure', config: PARAM, path: ['ExposureParam', 'MostTime'], options: EXPOSURES_US },
  { key: 'sharpness', config: COLOR, path: ['0', 'VideoColorParam', 'Acutance'], options: SHARPNESS_LEVELS, isLowByte: true },
  { key: 'wdr', config: PARAM_EX, path: ['BroadTrends', 'AutoGain'], options: TOGGLE },
  { key: 'wdrLevel', config: PARAM_EX, path: ['BroadTrends', 'Gain'], options: ['0', '25', '50', '75', '100'] },
  { key: 'dayNight', config: PARAM, path: ['DayNightColor'], options: ['0', '1', '2'] },
  { key: 'nightNoise', config: PARAM, path: ['Night_nfLevel'], options: ['0', '1', '2', '3', '4', '5'] },
  { key: 'backlight', config: PARAM, path: ['BLCMode'], options: TOGGLE },
  { key: 'flip', config: PARAM, path: ['PictureFlip'], options: TOGGLE },
  { key: 'mirror', config: PARAM, path: ['PictureMirror'], options: TOGGLE },
  { key: 'motionDetect', config: MOTION, path: ['Enable'], options: TOGGLE },
  { key: 'motionLevel', config: MOTION, path: ['Level'], options: ['1', '2', '3', '4', '5', '6'] },
  { key: 'humanDetect', config: 'Detect.HumanDetection.[0]', path: ['Enable'], options: TOGGLE },
  { key: 'track', config: TRACK, path: ['Enable'], options: TOGGLE, ability: TRACK_ABILITY },
  { key: 'trackLevel', config: TRACK, path: ['Sensitivity'], options: ['0', '1', '2'], ability: TRACK_ABILITY },
  { key: 'trackReturn', config: TRACK, path: ['ReturnTime'], options: ['10', '30', '60', '300'], ability: TRACK_ABILITY },
]

const HEX_RE = /^0x[0-9a-f]+$/i
const LOW_BYTE = 0xff

function valueAt(config: Json | null, path: string[]): unknown {
  return path.reduce<unknown>((node, key) => (node as Json | null | undefined)?.[key], config)
}

function withValueAt(node: unknown, [key, ...rest]: string[], value: unknown): unknown {
  if (key === undefined) return value
  const next = withValueAt((node as Json)[key], rest, value)
  return Array.isArray(node) ? node.map((item, i) => (String(i) === key ? next : item)) : { ...(node as Json), [key]: next }
}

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

function read({ path, isLowByte }: Definition, config: Json | null): string | null {
  const value = decode(valueAt(config, path))
  return value !== null && isLowByte ? String(Number(value) & LOW_BYTE) : value
}

function write({ path, isLowByte }: Definition, config: Json, value: string): Json {
  const raw = valueAt(config, path)
  const full = isLowByte ? String((Number(decode(raw)) & ~LOW_BYTE) | Number(value)) : value
  return withValueAt(config, path, encode(full, raw)) as Json
}

async function readAbilities(camera: CameraConfig): Promise<(name: string) => boolean> {
  const functions = (await camera.ability('SystemFunction'))?.OtherFunction as Json | undefined
  return (name) => functions?.[name] === true
}

function toSetting(
  definition: Definition,
  config: Json | null,
  hasAbility: (name: string) => boolean,
): CameraSetting | null {
  const { key, options, ability } = definition
  const value = read(definition, config)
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
  const { config } = definition
  const current = await camera.read(config)
  const setting = toSetting(definition, current, await readAbilities(camera))
  if (!current || !setting?.options.includes(value)) throw new Error('Ajuste inválido')
  await camera.write(config, write(definition, current, value))
  // Alguns modelos respondem que aceitaram e ignoram a mudança.
  if (read(definition, await camera.read(config)) !== value) throw new Error('A câmera manteve o valor anterior: este modelo não deixa mudar esse ajuste.')
  return readSettings(camera)
}
