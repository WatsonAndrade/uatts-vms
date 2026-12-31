import net from 'node:net'
import os from 'node:os'

export interface Adapter {
  name: string
  address: string
  netmask: string
  cidr: string
}

export interface ScanHit {
  host: string
  openPorts: number[]
}

// 80 sozinha é ruído (roteadores, impressoras); as demais indicam câmera/DVR.
const SCAN_PORTS = [80, 554, 8899, 34567]

const MAX_HOSTS = 1022
const CONNECT_TIMEOUT_MS = 1800
const CONCURRENCY = 256

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0
}

function intToIp(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.')
}

function prefixLength(netmask: string): number {
  return ipToInt(netmask).toString(2).replace(/0/g, '').length
}

export function listAdapters(): Adapter[] {
  const result: Adapter[] = []
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue
      result.push({ name, address: a.address, netmask: a.netmask, cidr: `${a.address}/${prefixLength(a.netmask)}` })
    }
  }
  return result
}

export function inSameSubnet(adapter: Adapter, ip: string): boolean {
  const mask = ipToInt(adapter.netmask)
  return (ipToInt(ip) & mask) >>> 0 === (ipToInt(adapter.address) & mask) >>> 0
}

export function resolveAdapter(address?: string): Adapter {
  const adapters = listAdapters()
  const chosen = address ? adapters.find((a) => a.address === address) : adapters[0]
  if (!chosen) throw new Error('Adaptador de rede não encontrado')
  return chosen
}

function subnetHosts(adapter: Adapter): string[] {
  const own = ipToInt(adapter.address)
  let mask = ipToInt(adapter.netmask)
  // Sub-rede grande demais: varre só o /24 do próprio IP.
  if (~mask >>> 0 > MAX_HOSTS) mask = ipToInt('255.255.255.0')
  const network = (own & mask) >>> 0
  const broadcast = (network | (~mask >>> 0)) >>> 0
  const hosts: string[] = []
  for (let ip = network + 1; ip < broadcast; ip++) {
    if (ip !== own) hosts.push(intToIp(ip))
  }
  return hosts
}

function probePort(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket()
    const done = (open: boolean) => {
      socket.destroy()
      resolve(open)
    }
    socket.setTimeout(CONNECT_TIMEOUT_MS)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
    socket.connect(port, host)
  })
}

export async function scanSubnet(adapter: Adapter): Promise<ScanHit[]> {
  const jobs = subnetHosts(adapter).flatMap((host) => SCAN_PORTS.map((port) => ({ host, port })))
  const open = new Map<string, number[]>()
  let next = 0

  async function worker(): Promise<void> {
    while (next < jobs.length) {
      const { host, port } = jobs[next++]
      if (await probePort(host, port)) open.set(host, [...(open.get(host) ?? []), port])
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  return [...open.entries()].map(([host, openPorts]) => ({ host, openPorts: openPorts.sort((a, b) => a - b) }))
}
