// Entrada e saída do YOLOX-tiny, que acha a pessoa pelo corpo, mesmo de costas.

export interface PersonBox {
  x: number
  y: number
  width: number
  height: number
  score: number
}

/** Lado da entrada, em px. */
export const PERSON_INPUT_SIZE = 416
/** Cinza que o modelo espera onde não há imagem. */
export const PERSON_PADDING = 'rgb(114, 114, 114)'
const STRIDES = [8, 16, 32]
const VALUES_PER_BOX = 85 // posição (4), certeza (1) e as 80 classes do COCO
// Em câmera real, pessoas deram de 0,70 a 0,92; casaco na cadeira e gatos, até 0,57.
const MIN_SCORE = 0.65

/** `scale` é quanto o quadro foi reduzido para caber na entrada. */
export function decodePeople(output: Float32Array, scale: number): PersonBox[] {
  const people: PersonBox[] = []
  let offset = 0
  for (const stride of STRIDES) {
    const cells = PERSON_INPUT_SIZE / stride
    for (let i = 0; i < cells * cells; i++, offset += VALUES_PER_BOX) {
      const [dx, dy, logWidth, logHeight, objectness, person] = output.subarray(offset, offset + 6)
      const score = objectness * person
      if (!(score >= MIN_SCORE)) continue
      const width = (Math.exp(logWidth) * stride) / scale
      const height = (Math.exp(logHeight) * stride) / scale
      const x = (((i % cells) + dx) * stride) / scale - width / 2
      const y = ((Math.floor(i / cells) + dy) * stride) / scale - height / 2
      people.push({ x, y, width, height, score })
    }
  }
  return people
}
