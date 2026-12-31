export interface FaceCandidate {
  image: ImageBitmap
  /** Variância do Laplaciano: quanto maior, mais nítido. */
  sharpness: number
}

export interface FaceRequest {
  id: number
  task: 'detect' | 'upscale'
  image: ImageBitmap
}

export type FaceReply =
  | { id: number; candidate: FaceCandidate | null }
  | { id: number; image: ImageBitmap }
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

function ask(task: FaceRequest['task'], image: ImageBitmap): Promise<FaceReply> {
  return new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    const request: FaceRequest = { id, task, image }
    getWorker().postMessage(request, [image])
  })
}

function toDataUrl(image: ImageBitmap): string {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext('2d')?.drawImage(image, 0, 0)
  image.close()
  return canvas.toDataURL('image/png')
}

export async function detectFaceCandidate(video: HTMLVideoElement): Promise<FaceCandidate | null> {
  if (!video.videoWidth || !video.videoHeight) return null
  const reply = await ask('detect', await createImageBitmap(video))
  return 'candidate' in reply ? reply.candidate : null
}

export async function finalizeCapture(candidate: FaceCandidate): Promise<string> {
  const reply = await ask('upscale', candidate.image)
  if (!('image' in reply)) throw new Error('Resposta inesperada do detector de rosto')
  return toDataUrl(reply.image)
}
