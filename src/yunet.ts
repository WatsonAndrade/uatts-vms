// Entrada e saída do YuNet, o detector de rosto do OpenCV Zoo.

export interface FaceBox {
  x: number
  y: number
  width: number
  height: number
  score: number
}

export interface FaceQuality {
  /** Altura do rosto no vídeo, em px. */
  faceHeight: number
  /** Variância do Laplaciano: quanto maior, mais nítido. */
  sharpness: number
}

/** A largura e a altura da entrada precisam ser múltiplas do maior passo. */
export const MAX_STRIDE = 32
const STRIDES = [8, 16, MAX_STRIDE]
const MIN_SCORE = 0.7
const MAX_OVERLAP = 0.3
const SIMILAR_SIZE = 1.2
const MUCH_CLOSER = 1.5
const SAME_PHOTO_MS = 500

export function toModelInput(rgba: Uint8ClampedArray): Float32Array {
  const count = rgba.length / 4
  const input = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    input[i] = rgba[i * 4 + 2]
    input[i + count] = rgba[i * 4 + 1]
    input[i + count * 2] = rgba[i * 4]
  }
  return input
}

function overlap(a: FaceBox, b: FaceBox): number {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  const shared = width * height
  return shared / (a.width * a.height + b.width * b.height - shared)
}

export function decodeFaces(outputs: Record<string, Float32Array>, inputWidth: number): FaceBox[] {
  const found: FaceBox[] = []
  for (const stride of STRIDES) {
    const cls = outputs[`cls_${stride}`]
    const obj = outputs[`obj_${stride}`]
    const box = outputs[`bbox_${stride}`]
    const columns = inputWidth / stride
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(cls[i] * obj[i])
      if (!(score >= MIN_SCORE)) continue
      const [dx, dy, logWidth, logHeight] = box.subarray(i * 4, i * 4 + 4)
      const width = Math.exp(logWidth) * stride
      const height = Math.exp(logHeight) * stride
      const x = ((i % columns) + dx) * stride - width / 2
      const y = (Math.floor(i / columns) + dy) * stride - height / 2
      found.push({ x, y, width, height, score })
    }
  }
  const kept: FaceBox[] = []
  for (const face of found.sort((a, b) => b.score - a.score)) {
    if (kept.every((other) => overlap(face, other) < MAX_OVERLAP)) kept.push(face)
  }
  return kept
}

export interface SavedFace {
  /** Epoch ms. */
  at: number
  /** Quando a câmera mostrou o quadro, em epoch ms. */
  takenAt: number
  faceHeight: number
}

// Se já há foto depois de `since`, só vale outra de quem chegou bem mais perto.
export function isWorthSaving(face: FaceQuality, saved: SavedFace, since: number): boolean {
  return saved.at < since || face.faceHeight >= saved.faceHeight * MUCH_CLOSER
}

/** A busca começa no quadro da foto da cena e pode escolher justo ele, segundos depois. */
export function isSamePhoto(takenAt: number, saved: SavedFace): boolean {
  return Math.abs(takenAt - saved.takenAt) < SAME_PHOTO_MS
}

// O tamanho pesa mais: um rosto distante pode ser nítido e ainda assim irreconhecível.
export function isBetterFace(a: FaceQuality, b: FaceQuality): boolean {
  if (a.faceHeight > b.faceHeight * SIMILAR_SIZE) return true
  return a.faceHeight * SIMILAR_SIZE >= b.faceHeight && a.sharpness > b.sharpness
}
