import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { isSessionId } from './onvif'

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

export function setPlayerHost(id: string, host: string): void {
  assertId(id)
  write(read().map((p) => (p.id === id ? { ...p, host } : p)))
}

// Ignora a resposta se o player mudou de endereço enquanto a busca rodava.
export function setPlayerSerial(id: string, host: string, serial: string): void {
  assertId(id)
  write(read().map((p) => (p.id === id && p.host === host ? { ...p, serial } : p)))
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
