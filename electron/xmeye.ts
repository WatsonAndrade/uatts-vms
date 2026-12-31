import dgram from 'node:dgram'
import { type Adapter, inSameSubnet, listAdapters } from './network'

export interface XmeyeHit {
  host: string
  name: string
  serial: string
}

const DISCOVERY_PORT = 34569
const SEARCH_MSG_ID = 1530
const LISTEN_MS = 3000

function searchPacket(): Buffer {
  const buf = Buffer.alloc(20)
  buf.writeUInt8(0xff, 0)
  buf.writeUInt16LE(SEARCH_MSG_ID, 14)
  return buf
}

// A câmera informa o IP como inteiro little-endian em hex ("0x0100A8C0" = 192.168.0.1).
function hexToIp(value: unknown): string | null {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{1,8}$/.test(value)) return null
  const n = Number.parseInt(value, 16)
  return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255].join('.')
}

function parseReply(msg: Buffer): XmeyeHit | null {
  const start = msg.indexOf('{')
  const end = msg.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const json = JSON.parse(msg.subarray(start, end + 1).toString('utf8'))
    const net = json['NetWork.NetCommon']
    const host = hexToIp(net?.HostIP)
    if (!net || !host) return null
    return {
      host,
      name: String(net.HostName ?? ''),
      serial: String(net.SN ?? ''),
    }
  } catch {
    return null
  }
}

function bindSocket(socket: dgram.Socket, address: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    socket.once('error', reject)
    // Porta fixa primeiro (algumas câmeras respondem para ela); se ocupada, porta livre.
    socket.bind(DISCOVERY_PORT, address, () => resolve())
  }).catch(
    () =>
      new Promise<void>((resolve, reject) => {
        socket.once('error', reject)
        socket.bind(0, address, () => resolve())
      }),
  )
}

export async function discoverXmeye(adapter: Adapter, onHit?: (hit: XmeyeHit) => void): Promise<XmeyeHit[]> {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  const found = new Map<string, XmeyeHit>()

  socket.on('message', (msg) => {
    const hit = parseReply(msg)
    if (!hit) return
    found.set(hit.serial || hit.host, hit)
    onHit?.(hit)
  })

  try {
    await bindSocket(socket, adapter.address)
    socket.setBroadcast(true)
    const packet = searchPacket()
    const send = () => socket.send(packet, DISCOVERY_PORT, '255.255.255.255')
    send()
    const retry = setTimeout(send, 1200)
    await new Promise<void>((resolve) => setTimeout(resolve, LISTEN_MS))
    clearTimeout(retry)
  } catch {
    return [...found.values()]
  } finally {
    socket.close()
  }
  return [...found.values()]
}

let search: Promise<XmeyeHit[]> | null = null
const hitListeners = new Set<(hit: XmeyeHit) => void>()

// Compartilhada: vários players reconectando juntos disputariam a mesma porta UDP.
function searchAllAdapters(): Promise<XmeyeHit[]> {
  search ??= Promise.all(
    listAdapters().map(async (adapter) => {
      const isReachable = (hit: XmeyeHit) => inSameSubnet(adapter, hit.host)
      const notify = (hit: XmeyeHit) => isReachable(hit) && hitListeners.forEach((listener) => listener(hit))
      return (await discoverXmeye(adapter, notify)).filter(isReachable)
    }),
  )
    .then((hits) => hits.flat())
    .finally(() => {
      search = null
    })
  return search
}

function findHit(matches: (hit: XmeyeHit) => boolean): Promise<XmeyeHit | undefined> {
  return new Promise((resolve, reject) => {
    const listener = (hit: XmeyeHit) => matches(hit) && resolve(hit)
    hitListeners.add(listener)
    searchAllAdapters()
      .then((hits) => resolve(hits.find(matches)), reject)
      .finally(() => hitListeners.delete(listener))
  })
}

export async function listNearby(): Promise<{ host: string; name: string }[]> {
  return (await searchAllAdapters()).map(({ host, name }) => ({ host, name }))
}

export async function findHostBySerial(serial: string): Promise<string | null> {
  return (await findHit((hit) => hit.serial === serial))?.host ?? null
}

export async function findDeviceByHost(host: string): Promise<{ serial: string; name: string } | null> {
  const hit = await findHit((h) => h.host === host)
  return hit?.serial ? { serial: hit.serial, name: hit.name } : null
}
