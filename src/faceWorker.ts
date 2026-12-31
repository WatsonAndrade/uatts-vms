/// <reference types="vite/client" />
// Num worker porque detectar e ampliar o rosto travaria a tela.
import * as tf from '@tensorflow/tfjs'
import * as ort from 'onnxruntime-web/wasm'
import Upscaler from 'upscaler'
import type { FaceCandidate, FaceReply, FaceRequest } from './faceDetector'
import { type FaceBox, MAX_STRIDE, decodeFaces, toModelInput } from './yunet'

// No build o worker fica em assets/, ao lado de models/.
const MODELS_URL = new URL(import.meta.env.DEV ? '/models/' : '../models/', self.location.href).href

ort.env.wasm.numThreads = 1 // mais que isso exige isolamento de origem, que o app não usa

let detectorPromise: Promise<ort.InferenceSession> | null = null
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

function loadDetector(): Promise<ort.InferenceSession> {
  if (!detectorPromise) {
    const url = `${MODELS_URL}yunet/face_detection_yunet_2026may.onnx`
    detectorPromise = ort.InferenceSession.create(url).catch((error: unknown) => {
      detectorPromise = null
      throw error
    })
  }
  return detectorPromise
}

// Imagens maiores são reduzidas: o tempo cresce com a área.
const MAX_INPUT_DIM = 1920
// Menor que isso não dá para reconhecer ninguém na foto.
const MIN_FACE_HEIGHT = 30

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

async function findFaces(frame: ImageBitmap): Promise<FaceBox[]> {
  const detector = await loadDetector()
  const scale = Math.min(1, MAX_INPUT_DIM / Math.max(frame.width, frame.height))
  const width = Math.ceil((frame.width * scale) / MAX_STRIDE) * MAX_STRIDE
  const height = Math.ceil((frame.height * scale) / MAX_STRIDE) * MAX_STRIDE
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  if (!ctx) return []
  ctx.drawImage(frame, 0, 0, frame.width * scale, frame.height * scale)
  const input = toModelInput(ctx.getImageData(0, 0, width, height).data)
  const results = await detector.run({ input: new ort.Tensor('float32', input, [1, 3, height, width]) })
  const outputs = Object.fromEntries(
    Object.entries(results).map(([name, tensor]) => [name, tensor.data as Float32Array]),
  )
  return decodeFaces(outputs, width).map((face) => ({
    score: face.score,
    x: face.x / scale,
    y: face.y / scale,
    width: face.width / scale,
    height: face.height / scale,
  }))
}

async function detect(frame: ImageBitmap): Promise<FaceCandidate | null> {
  // O maior rosto é o mais perto da câmera.
  const [face] = (await findFaces(frame)).sort((a, b) => b.width * b.height - a.width * a.height)
  if (!face || face.height < MIN_FACE_HEIGHT) return null

  const padX = face.width * PADDING
  const padY = face.height * PADDING
  const cropX = Math.max(0, face.x - padX)
  const cropY = Math.max(0, face.y - padY)
  const cropW = Math.min(frame.width - cropX, face.width + padX * 2)
  const cropH = Math.min(frame.height - cropY, face.height + padY * 2)
  if (cropW < 1 || cropH < 1) return null

  const canvas = new OffscreenCanvas(cropW, cropH)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(frame, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH)

  const sharpness = sharpnessScore(canvas)
  return { image: canvas.transferToImageBitmap(), faceHeight: face.height, sharpness }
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
