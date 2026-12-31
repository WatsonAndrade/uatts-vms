import type { PersonBox } from './person'
import type { FaceBox, FaceQuality } from './yunet'

export type Area = Omit<FaceBox, 'score'>

export interface FaceCandidate extends FaceQuality {
  /** Quadro inteiro da câmera. */
  image: ImageBitmap
  /** Onde está o rosto, com margem. */
  area: Area
  /** Epoch ms. */
  takenAt: number
}

export interface Photo {
  photo: Blob
  /** Só o rosto, se houver, para a lista de eventos. */
  thumbnail: Blob
}

type FaceTask = { task: 'detect' } | { task: 'people' } | { task: 'photo'; area: Area }

export type FaceRequest = FaceTask & { id: number; image: ImageBitmap }

export type FaceReply =
  | { id: number; candidate: Omit<FaceCandidate, 'takenAt'> | null }
  | { id: number; people: PersonBox[] }
  | { id: number; photo: Photo }
  | { id: number; error: string }

interface Pending {
  resolve: (reply: FaceReply) => void
  reject: (error: Error) => void
}

const pending = new Map<number, Pending>()
let worker: Worker | null = null
let nextId = 0

// Criado só no primeiro movimento, para não pesar na abertura do app.
function getWorker(): Worker {
  if (worker) return worker
  const created = new Worker(new URL('./faceWorker.ts', import.meta.url), { type: 'module' })
  created.onmessage = ({ data }: MessageEvent<FaceReply>) => {
    const request = pending.get(data.id)
    pending.delete(data.id)
    if ('error' in data) request?.reject(new Error(data.error))
    else request?.resolve(data)
  }
  created.onerror = () => {
    created.terminate()
    worker = null
    pending.forEach(({ reject }) => reject(new Error('Detector de rosto parou')))
    pending.clear()
  }
  worker = created
  return created
}

function ask(task: FaceTask, image: ImageBitmap): Promise<FaceReply> {
  return new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    const request: FaceRequest = { ...task, id, image }
    getWorker().postMessage(request, [image])
  })
}

export async function detectFaceCandidate(video: HTMLVideoElement): Promise<FaceCandidate | null> {
  if (!video.videoWidth || !video.videoHeight) return null
  const takenAt = Date.now()
  const reply = await ask({ task: 'detect' }, await createImageBitmap(video))
  return 'candidate' in reply && reply.candidate ? { ...reply.candidate, takenAt } : null
}

export async function detectPeople(video: HTMLVideoElement): Promise<PersonBox[]> {
  const reply = await ask({ task: 'people' }, await createImageBitmap(video))
  return 'people' in reply ? reply.people : []
}

/** O quadro atual, sem procurar rosto. */
export async function captureScene(video: HTMLVideoElement): Promise<FaceCandidate> {
  const takenAt = Date.now()
  const image = await createImageBitmap(video)
  const area = { x: 0, y: 0, width: image.width, height: image.height }
  return { image, area, takenAt, faceHeight: 0, sharpness: 0 }
}

export async function takePhoto({ image, area }: FaceCandidate): Promise<Photo> {
  const reply = await ask({ task: 'photo', area }, image)
  if (!('photo' in reply)) throw new Error('Resposta inesperada do detector de rosto')
  return reply.photo
}
