import type { Offset } from './follow'

export const SCENE_WIDTH = 64
export const SCENE_HEIGHT = 36
// Um toque anda no máximo meio quadro; além disso sobra pouca imagem em comum para comparar.
const MAX_SHIFT_X = SCENE_WIDTH / 2
const MAX_SHIFT_Y = SCENE_HEIGHT / 2
const MIN_LIKENESS = 0.6
// Calibrado em câmeras reais: pega uma pessoa longe e ignora o ruído e o relógio da imagem.
const CHANGED_CELL = 24 // de 765, a soma das três cores
const MIN_CHANGED_CELLS = 2

/** Miniatura em tons de cinza do que a câmera mostra. */
export type Scene = Float32Array

function sceneFrom(rgba: Uint8ClampedArray): Scene {
  return Float32Array.from({ length: SCENE_WIDTH * SCENE_HEIGHT }, (_, i) => rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2])
}

const canvas = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(SCENE_WIDTH, SCENE_HEIGHT)
const context = canvas?.getContext('2d', { willReadFrequently: true })

export function captureScene(video: HTMLVideoElement): Scene {
  if (!context) throw new Error('Não consegui ler a imagem da câmera')
  context.imageSmoothingQuality = 'high'
  context.drawImage(video, 0, 0, SCENE_WIDTH, SCENE_HEIGHT)
  return sceneFrom(context.getImageData(0, 0, SCENE_WIDTH, SCENE_HEIGHT).data)
}

/** Algo entrou, saiu ou andou. Luz que muda a imagem toda por igual não conta. */
export function hasChanged(before: Scene, after: Scene): boolean {
  const differences = after.map((value, i) => value - before[i])
  const light = differences.slice().sort()[differences.length >> 1]
  return differences.filter((d) => Math.abs(d - light) > CHANGED_CELL).length >= MIN_CHANGED_CELLS
}

/** Correlação da parte em comum quando a imagem anda (dx, dy): 1 é igual, 0 não tem relação. */
function likeness(before: Scene, after: Scene, dx: number, dy: number): number {
  let n = 0
  let sumA = 0
  let sumB = 0
  let sumAA = 0
  let sumBB = 0
  let sumAB = 0
  for (let y = Math.max(0, dy); y < SCENE_HEIGHT + Math.min(0, dy); y++) {
    for (let x = Math.max(0, dx); x < SCENE_WIDTH + Math.min(0, dx); x++) {
      const a = before[(y - dy) * SCENE_WIDTH + x - dx]
      const b = after[y * SCENE_WIDTH + x]
      n++
      sumA += a
      sumB += b
      sumAA += a * a
      sumBB += b * b
      sumAB += a * b
    }
  }
  const spread = (n * sumAA - sumA * sumA) * (n * sumBB - sumB * sumB)
  return spread > 0 ? (n * sumAB - sumA * sumB) / Math.sqrt(spread) : 0
}

/** Quanto a câmera virou, em fração do quadro. Null quando as duas imagens não têm o que comparar. */
export function cameraTravel(before: Scene, after: Scene): Offset | null {
  let best = { right: 0, up: 0, score: likeness(before, after, 0, 0) }
  for (let up = -MAX_SHIFT_Y; up <= MAX_SHIFT_Y; up++) {
    for (let right = -MAX_SHIFT_X; right <= MAX_SHIFT_X; right++) {
      // A câmera vira para a direita e a imagem anda para a esquerda.
      const score = likeness(before, after, -right, up)
      if (score > best.score) best = { right, up, score }
    }
  }
  // No limite da busca, a semelhança costuma ser coincidência entre duas cenas diferentes.
  const isAtLimit = Math.abs(best.right) === MAX_SHIFT_X || Math.abs(best.up) === MAX_SHIFT_Y
  if (isAtLimit || best.score < MIN_LIKENESS) return null
  return { x: best.right / SCENE_WIDTH, y: best.up / SCENE_HEIGHT }
}
