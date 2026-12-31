import { inSameSubnet, resolveAdapter, scanSubnet } from './network'
import { discoverOnvif } from './onvif'
import { discoverXmeye } from './xmeye'

export interface FoundCamera {
  host: string
  port: number
  onvif: boolean
  xmeye: boolean
  openPorts: number[]
  name: string
  serial: string
  /** false = a câmera está em outra faixa de IP e o PC não consegue abri-la por TCP. */
  reachable: boolean
}

const ONVIF_FALLBACK_PORTS = [8899, 80]

function suggestedPort(openPorts: number[]): number {
  return ONVIF_FALLBACK_PORTS.find((p) => openPorts.includes(p)) ?? 80
}

export async function discoverAll(adapterAddress?: string): Promise<FoundCamera[]> {
  const adapter = resolveAdapter(adapterAddress)
  const [wsHits, scanHits, xmeyeHits] = await Promise.all([
    discoverOnvif(adapter.name).catch(() => []),
    scanSubnet(adapter),
    discoverXmeye(adapter).catch(() => []),
  ])

  const found = new Map<string, FoundCamera>()
  const upsert = (host: string, patch: Partial<FoundCamera>) => {
    const prev: FoundCamera = found.get(host) ?? {
      host,
      port: 80,
      onvif: false,
      xmeye: false,
      openPorts: [],
      name: '',
      serial: '',
      reachable: inSameSubnet(adapter, host),
    }
    found.set(host, { ...prev, ...patch })
  }

  for (const hit of scanHits) {
    if (!hit.openPorts.some((p) => p !== 80)) continue // só a 80 é ruído
    upsert(hit.host, {
      port: suggestedPort(hit.openPorts),
      xmeye: hit.openPorts.includes(34567),
      openPorts: hit.openPorts,
    })
  }

  for (const hit of wsHits) upsert(hit.host, { port: hit.port, onvif: true })

  for (const hit of xmeyeHits) upsert(hit.host, { xmeye: true, name: hit.name, serial: hit.serial })

  return [...found.values()].sort((a, b) => a.host.localeCompare(b.host, undefined, { numeric: true }))
}
