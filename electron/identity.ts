import type { Preset } from './presets'

export interface CameraIdentity {
  /** Nome dado pelo usuário; vazio = nenhum. */
  alias: string
  /** Nome da câmera na rede. */
  deviceName: string
  serial: string
}

interface IdentityRecord {
  host: string
  serial?: string
  deviceName?: string
  alias?: string
  /** Câmera que recebeu o apelido: número de série ou, se ela não informa um, o IP. */
  aliasOwner?: string
  presets?: Preset[]
  /** Câmera em que as posições foram salvas. */
  presetsSerial?: string
}

export interface Device {
  serial: string
  name: string
}

const MAX_ALIAS = 40

export function identityOf({ host, serial, deviceName, alias, aliasOwner }: IdentityRecord): CameraIdentity {
  const isOwner = aliasOwner === host || (serial !== undefined && aliasOwner === serial)
  return { alias: isOwner ? (alias ?? '') : '', deviceName: deviceName ?? '', serial: serial ?? '' }
}

export function withAlias<T extends IdentityRecord>(player: T, alias: string): T {
  return { ...player, alias: alias.trim().slice(0, MAX_ALIAS), aliasOwner: player.serial ?? player.host }
}

export function withDevice<T extends IdentityRecord>(player: T, { serial, name }: Device): T {
  return {
    ...player,
    serial,
    deviceName: name,
    aliasOwner: player.aliasOwner === player.host ? serial : player.aliasOwner,
    presetsSerial: player.presetsSerial ?? (player.presets?.length ? serial : undefined),
  }
}

export function presetsOf({ serial, presets, presetsSerial }: IdentityRecord): Preset[] {
  const isOwner = presetsSerial === undefined || presetsSerial === serial
  return isOwner ? (presets ?? []) : []
}

/** Sem saber qual câmera é, salvar apagaria as posições já guardadas de outra. */
export function canSavePresets({ serial, presetsSerial }: IdentityRecord): boolean {
  return presetsSerial === undefined || serial !== undefined
}
