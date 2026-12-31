import type { CameraIdentity, CameraInfo } from './types'

interface CameraNames {
  title: string
  /** Nome que a própria câmera informa. */
  realName: string
  /** Apelido junto do nome verdadeiro, para os registros. */
  traceable: string
}

export function cameraNames(
  { alias, deviceName }: CameraIdentity,
  camera: Pick<CameraInfo, 'manufacturer' | 'model'> | null,
): CameraNames {
  const model = camera ? `${camera.manufacturer} ${camera.model}`.trim() : ''
  const realName = deviceName || model
  const title = alias || model || deviceName || 'Nova câmera'
  return { title, realName, traceable: alias && realName ? `${alias} (${realName})` : title }
}
