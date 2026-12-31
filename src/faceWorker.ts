/// <reference types="vite/client" />
// Num worker porque detectar o rosto e gerar a foto travaria a tela.
import * as ort from 'onnxruntime-web/wasm'
import type { Area, FaceCandidate, FaceReply, FaceRequest, Photo } from './faceDetector'
import { PERSON_INPUT_SIZE, PERSON_PADDING, type PersonBox, decodePeople } from './person'
import { type FaceBox, MAX_STRIDE, decodeFaces, toModelInput } from './yunet'

// No build o worker fica em assets/, ao lado de models/.
const MODELS_URL = new URL(import.meta.env.DEV ? '/models/' : '../models/', self.location.href).href

ort.env.wasm.numThreads = 1 // mais que isso exige isolamento de origem, que o app não usa

const FACE_MODEL = 'yunet/face_detection_yunet_2026may.onnx'
const PERSON_MODEL = 'yolox/yolox_tiny.onnx'
const models = new Map<string, Promise<ort.InferenceSession>>()

function loadModel(path: string): Promise<ort.InferenceSession> {
  const loaded = models.get(path)
  if (loaded) return loaded
  const loading = ort.InferenceSession.create(MODELS_URL + path).catch((error: unknown) => {
    models.delete(path)
    throw error
  })
  models.set(path, loading)
  return loading
}

// Imagens maiores são reduzidas: o tempo cresce com a área.
const MAX_INPUT_DIM = 1920
// Menor que isso não dá para reconhecer ninguém na foto.
const MIN_FACE_HEIGHT = 30

const PADDING = 0.6 // margem ao redor do rosto, proporcional ao tamanho dele
const SHARPNESS_SAMPLE_SIZE = 64
const JPEG_QUALITY = 0.92
const THUMBNAIL_WIDTH = 320

// Variância do Laplaciano: cai quando há desfoque de movimento.
function sharpnessScore(frame: ImageBitmap, { x, y, width, height }: Area): number {
  const canvas = new OffscreenCanvas(SHARPNESS_SAMPLE_SIZE, SHARPNESS_SAMPLE_SIZE)
  const ctx = canvas.getContext('2d')
  if (!ctx) return 0
  ctx.drawImage(frame, x, y, width, height, 0, 0, SHARPNESS_SAMPLE_SIZE, SHARPNESS_SAMPLE_SIZE)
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
  const detector = await loadModel(FACE_MODEL)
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

async function findPeople(frame: ImageBitmap): Promise<PersonBox[]> {
  const detector = await loadModel(PERSON_MODEL)
  const size = PERSON_INPUT_SIZE
  const scale = size / Math.max(frame.width, frame.height)
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })
  if (!ctx) return []
  ctx.fillStyle = PERSON_PADDING
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(frame, 0, 0, frame.width * scale, frame.height * scale)
  const input = toModelInput(ctx.getImageData(0, 0, size, size).data)
  const results = await detector.run({ [detector.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, size, size]) })
  return decodePeople(results[detector.outputNames[0]].data as Float32Array, scale)
}

async function detect(frame: ImageBitmap): Promise<Omit<FaceCandidate, 'takenAt'> | null> {
  // O maior rosto é o mais perto da câmera.
  const [face] = (await findFaces(frame)).sort((a, b) => b.width * b.height - a.width * a.height)
  if (!face || face.height < MIN_FACE_HEIGHT) return null

  const area = withMargin(face, frame)
  return { image: frame, area, faceHeight: face.height, sharpness: sharpnessScore(frame, area) }
}

function withMargin(face: FaceBox, frame: ImageBitmap): Area {
  const padX = face.width * PADDING
  const padY = face.height * PADDING
  const x = Math.max(0, face.x - padX)
  const y = Math.max(0, face.y - padY)
  return {
    x,
    y,
    width: Math.min(frame.width - x, face.width + padX * 2),
    height: Math.min(frame.height - y, face.height + padY * 2),
  }
}

function toJpeg(frame: ImageBitmap, { x, y, width, height }: Area, maxWidth = width): Promise<Blob> {
  const scale = Math.min(1, maxWidth / width)
  const canvas = new OffscreenCanvas(width * scale, height * scale)
  canvas.getContext('2d')?.drawImage(frame, x, y, width, height, 0, 0, canvas.width, canvas.height)
  return canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })
}

// A foto é o quadro inteiro: ampliar o rosto distorcia quem estava longe.
async function takePhoto(frame: ImageBitmap, face: Area): Promise<Photo> {
  const full = { x: 0, y: 0, width: frame.width, height: frame.height }
  const [photo, thumbnail] = await Promise.all([toJpeg(frame, full), toJpeg(frame, face, THUMBNAIL_WIDTH)])
  return { photo, thumbnail }
}

async function answer(request: FaceRequest): Promise<void> {
  const { id, image } = request
  try {
    if (request.task === 'photo') {
      reply({ id, photo: await takePhoto(image, request.area).finally(() => image.close()) }, [])
      return
    }
    if (request.task === 'people') {
      reply({ id, people: await findPeople(image).finally(() => image.close()) }, [])
      return
    }
    const candidate = await detect(image).catch((error: unknown) => {
      image.close()
      throw error
    })
    if (!candidate) image.close()
    reply({ id, candidate }, candidate ? [image] : [])
  } catch (error) {
    reply({ id, error: error instanceof Error ? error.message : String(error) }, [])
  }
}

function reply(message: FaceReply, transfer: Transferable[]): void {
  self.postMessage(message, { transfer })
}

self.onmessage = (event: MessageEvent<FaceRequest>) => void answer(event.data)
