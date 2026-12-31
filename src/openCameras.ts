export interface OpenPlayer {
  key: string
  host: string
  serial?: string
}

interface CameraAddress {
  host: string
  serial?: string
  /** Player que já tem o número de série desta câmera. */
  playerId?: string
}

/** Player que já mostra esta câmera, se houver. */
export function findOpenPlayer(camera: CameraAddress, players: OpenPlayer[], except?: string): string | undefined {
  const others = players.filter((p) => p.key !== except)
  const host = camera.host.trim()
  // O DHCP pode ter dado o IP de uma câmera desligada a outra.
  const isOtherCamera = (p: OpenPlayer) => Boolean(camera.serial && p.serial && camera.serial !== p.serial)
  const match =
    others.find((p) => p.key === camera.playerId) ??
    others.find((p) => host !== '' && p.host === host && !isOtherCamera(p))
  return match?.key
}
