/// <reference types="vite/client" />
// Num worker porque a primeira detecção compila shaders por alguns segundos e travaria a tela.
import * as tf from '@tensorflow/tfjs'
import * as blazeface from '@tensorflow-models/blazeface'
import Upscaler from 'upscaler'
import type { FaceCandidate, FaceReply, FaceRequest } from './faceDetector'

// No build o worker fica em assets/, ao lado de models/.
const MODELS_URL = new URL(import.meta.env.DEV ? '/models/' : '../models/', self.location.href).href

let modelPromise: Promise<blazeface.BlazeFaceModel> | null = null
let upscaler: InstanceType<typeof Upscaler> | null = null

// O modelo é descrito aqui porque '@upscalerjs/esrgan-slim/2x' sempre busca na CDN, mesmo com cópia local.
function getUpscaler(): InstanceType<typeof Upscaler> {
  if (!upscaler) {
    upscaler = new Upscaler({
      model: {
        path: `${MODELS_URL}x2/model.json`,
        scale: 2,
        modelType: 'layers',
        inputRange: [0, 255],
        outputRange: [0, 255],
      },
    })
  }
  return upscaler
}

// Acima disso leva vários segundos e não melhora o recorte.
const UPSCALE_MAX_DIM = 500

// Modelo local: o padrão da biblioteca baixa da internet, e o CSP bloqueia.
function loadModel(): Promise<blazeface.BlazeFaceModel> {
  if (!modelPromise) {
    modelPromise = blazeface.load({ modelUrl: `${MODELS_URL}blazeface/model.json` }).catch((error: unknown) => {
      modelPromise = null
      throw error
    })
  }
  return modelPromise
}

const PADDING = 0.6 // margem ao redor do rosto, proporcional ao tamanho dele
const SHARPNESS_SAMPLE_SIZE = 64

// Variância do Laplaciano: cai quando há desfoque de movimento.
function sharpnessScore(source: OffscreenCanvas): number {
  const canvas = new OffscreenCanvas(SHARPNESS_SAMPLE_SIZE, SHARPNESS_SAMPLE_SIZE)
  const ctx = canvas.getContext('2d')
  if (!ctx) return 0
  ctx.drawImage(source, 0, 0, SHARPNESS_SAMPLE_SIZE, SHARPNESS_SAMPLE_SIZE)
  const { data } = ctx.getImageData(0, 0, SHARPNESS_SAMPLE_SIZE, SHARPNESS_SAMPLE_SIZE)

  const w = SHARPNESS_SAMPLE_SIZE
  const gray = new Float32Array(w * w)
  for (let i = 0; i < gray.length; i++) {
    const o = i * 4
    gray[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]
  }

  let sum = 0
  let sumSq = 0
  let count = 0
  for (let y = 1; y < w - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x
      const laplacian = gray[idx - 1] + gray[idx + 1] + gray[idx - w] + gray[idx + w] - 4 * gray[idx]
      sum += laplacian
      sumSq += laplacian * laplacian
      count++
    }
  }
  const mean = sum / count
  return sumSq / count - mean * mean
}

async function detect(frame: ImageBitmap): Promise<FaceCandidate | null> {
  const model = await loadModel()
  const pixels = tf.browser.fromPixels(frame)
  const predictions = await model.estimateFaces(pixels, false).finally(() => pixels.dispose())
  if (predictions.length === 0) return null

  // O maior rosto é o mais perto da câmera.
  let best = predictions[0]
  let bestArea = 0
  for (const p of predictions) {
    const [x1, y1] = p.topLeft as [number, number]
    const [x2, y2] = p.bottomRight as [number, number]
    const area = Math.abs(x2 - x1) * Math.abs(y2 - y1)
    if (area > bestArea) {
      bestArea = area
      best = p
    }
  }

  const [x1, y1] = best.topLeft as [number, number]
  const [x2, y2] = best.bottomRight as [number, number]
  const w = x2 - x1
  const h = y2 - y1
  const padX = w * PADDING
  const padY = h * PADDING

  const cropX = Math.max(0, x1 - padX)
  const cropY = Math.max(0, y1 - padY)
  const cropW = Math.min(frame.width - cropX, w + padX * 2)
  const cropH = Math.min(frame.height - cropY, h + padY * 2)
  if (cropW < 1 || cropH < 1) return null

  const canvas = new OffscreenCanvas(cropW, cropH)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(frame, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH)

  const sharpness = sharpnessScore(canvas)
  return { image: canvas.transferToImageBitmap(), sharpness }
}

// Super-resolução em vez de filtro de nitidez, que amplificava o ruído do sensor.
async function upscale(image: ImageBitmap): Promise<ImageBitmap> {
  if (Math.max(image.width, image.height) > UPSCALE_MAX_DIM) return image
  const used: tf.Tensor[] = []
  try {
    const input = tf.browser.fromPixels(image)
    used.push(input)
    const output = await getUpscaler().upscale(input, { output: 'tensor', patchSize: 64, padding: 2 })
    used.push(output)
    const colors = tf.tidy(() => output.clipByValue(0, 255).toInt() as tf.Tensor3D)
    used.push(colors)
    const [height, width] = colors.shape
    const pixels = new Uint8ClampedArray(await tf.browser.toPixels(colors))
    const result = await createImageBitmap(new ImageData(pixels, width, height))
    image.close()
    return result
  } catch {
    upscaler = null // pode não ter carregado: tenta de novo na próxima captura
    return image
  } finally {
    tf.dispose(used)
  }
}

async function answer({ id, task, image }: FaceRequest): Promise<void> {
  try {
    if (task === 'upscale') {
      const result = await upscale(image)
      reply({ id, image: result }, [result])
      return
    }
    const candidate = await detect(image).finally(() => image.close())
    reply({ id, candidate }, candidate ? [candidate.image] : [])
  } catch (error) {
    reply({ id, error: error instanceof Error ? error.message : String(error) }, [])
  }
}

function reply(message: FaceReply, transfer: Transferable[]): void {
  self.postMessage(message, { transfer })
}

self.onmessage = (event: MessageEvent<FaceRequest>) => void answer(event.data)
