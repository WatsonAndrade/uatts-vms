import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { type CameraIdentity, canSavePresets, type Device, identityOf, presetsOf, withAlias, withDevice } from './identity'
import { isSessionId } from './onvif'
import type { Preset } from './presets'

interface SavedPlayer {
  id: string
  host: string
  port: number
  user: string
  profileToken: string
  /** Tamanho do player em px; 0 = padrão. */
  width: number
  height: number
  /** Criptografada pelo safeStorage, em base64. */
  passEnc: string | null
  serial?: string
  deviceName?: string
  alias?: string
  aliasOwner?: string
  presets?: Preset[]
  presetsSerial?: string
}

export interface PlayerSummary {
  id: string
  host: string
  port: number
  user: string
  profileToken: string
  width: number
  height: number
  hasPassword: boolean
  identity: CameraIdentity
}

const MIN_SIZE = 200
const MAX_SIZE = 5000

interface PlayerInput {
  id: string
  host: string
  port: number
  user: string
  /** Vazia ou ausente mantém a senha salva. */
  pass?: string
  profileToken?: string
  serial?: string
}

const file = () => path.join(app.getPath('userData'), 'players.json')

function read(): SavedPlayer[] {
  try {
    const data = JSON.parse(fs.readFileSync(file(), 'utf8'))
    return Array.isArray(data.players) ? data.players : []
  } catch {
    return []
  }
}

function write(players: SavedPlayer[]): void {
  const target = file()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ players }, null, 2))
  fs.renameSync(tmp, target)
}

function assertId(id: string): void {
  if (!isSessionId(id)) throw new Error('Player inválido')
}

function encrypt(pass: string): string | null {
  if (!pass || !safeStorage.isEncryptionAvailable()) return null
  return safeStorage.encryptString(pass).toString('base64')
}

export function listPlayers(): PlayerSummary[] {
  return read().map((p) => ({
    id: p.id,
    host: p.host,
    port: p.port,
    user: p.user,
    profileToken: p.profileToken,
    width: p.width ?? 0,
    height: p.height ?? 0,
    hasPassword: p.passEnc !== null,
    identity: identityOf(p),
  }))
}

export function savePlayer(input: PlayerInput): void {
  assertId(input.id)
  const players = read()
  const index = players.findIndex((p) => p.id === input.id)
  const prev = index >= 0 ? players[index] : undefined
  const next: SavedPlayer = {
    id: input.id,
    host: input.host,
    port: input.port,
    user: input.user,
    profileToken: input.profileToken ?? prev?.profileToken ?? '',
    width: prev?.width ?? 0,
    height: prev?.height ?? 0,
    passEnc: input.pass ? encrypt(input.pass) : (prev?.passEnc ?? null),
    serial: input.serial,
    deviceName: input.serial ? prev?.deviceName : undefined,
    alias: prev?.alias,
    aliasOwner: prev?.aliasOwner,
    // Sem número de série, IP novo pode ser outra câmera.
    presets: prev?.presetsSerial || prev?.host === input.host ? prev?.presets : undefined,
    presetsSerial: prev?.presetsSerial,
  }
  if (index >= 0) players[index] = next
  else players.push(next)
  write(players)
}

export function getSavedPlayer(id: string): PlayerSummary | undefined {
  assertId(id)
  return listPlayers().find((p) => p.id === id)
}

export function getSavedPassword(id: string): string | null {
  assertId(id)
  const enc = read().find((p) => p.id === id)?.passEnc
  if (!enc) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}

export function getSavedSerial(id: string): string | undefined {
  assertId(id)
  return read().find((p) => p.id === id)?.serial
}

export function findPlayerBySerial(serial: string): string | undefined {
  return serial ? read().find((p) => p.serial === serial)?.id : undefined
}

export function getPlayerPresets(id: string): Preset[] {
  assertId(id)
  const player = read().find((p) => p.id === id)
  return player ? presetsOf(player) : []
}

export function assertCanSavePresets(id: string): void {
  const player = read().find((p) => p.id === id)
  if (player && !canSavePresets(player)) throw new Error('Ainda não reconheci esta câmera. Tente salvar de novo em instantes.')
}

export function setPlayerPresets(id: string, presets: Preset[]): void {
  assertId(id)
  write(read().map((p) => (p.id === id ? { ...p, presets, presetsSerial: p.serial } : p)))
}

export function setPlayerHost(id: string, host: string): void {
  assertId(id)
  write(read().map((p) => (p.id === id ? { ...p, host } : p)))
}

// Ignora a resposta se o player mudou de endereço enquanto a busca rodava.
export function setPlayerDevice(id: string, host: string, device: Device): void {
  assertId(id)
  write(read().map((p) => (p.id === id && p.host === host ? withDevice(p, device) : p)))
}

export function setPlayerAlias(id: string, alias: string): void {
  assertId(id)
  const players = read()
  if (!players.some((p) => p.id === id)) throw new Error('Conecte a câmera antes de renomear')
  write(players.map((p) => (p.id === id ? withAlias(p, alias) : p)))
}

export function setPlayerProfile(id: string, profileToken: string): void {
  assertId(id)
  const players = read()
  const player = players.find((p) => p.id === id)
  if (!player) return
  player.profileToken = profileToken
  write(players)
}

export function setPlayerSize(id: string, width: number, height: number): void {
  assertId(id)
  const players = read()
  const player = players.find((p) => p.id === id)
  if (!player) return
  const clamp = (v: number) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(Number(v) || 0)))
  player.width = clamp(width)
  player.height = clamp(height)
  write(players)
}

export function removePlayer(id: string): void {
  assertId(id)
  write(read().filter((p) => p.id !== id))
}
