type Send = () => Promise<void>

interface Lane {
  queue: Promise<unknown>
  /** Último comando pedido: um "mover" ultrapassado não é repetido. */
  latest: number
  prefersNative: boolean
}

const DROPPED_RE = /socket hang up|ECONNRESET|EPIPE|Network timeout|conexão nativa|DVRIP encerrada|respondeu ao DVRIP/i
const REPLY_TIMEOUT_MS = 2000
const STOP_RETRY_MS = 1000
// Cobre os 30 s que a conexão nativa pode levar para voltar: sem o "parar", a câmera gira até o fim do curso.
const STOP_ATTEMPTS = 35
export const MAX_NUDGE_MS = 1500
// Câmera fora do ar não pode segurar o fechamento do app.
const END_TIMEOUT_MS = 3000

interface Nudge {
  finishEarly: () => void
  done: Promise<void>
}

const lanes = new Map<string, Lane>()
const nudges = new Map<string, Nudge>()

const isDropped = (error: unknown) => error instanceof Error && DROPPED_RE.test(error.message)

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Uma resposta lenta não pode segurar o "parar".
function withTimeout(send: Send): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Network timeout')), REPLY_TIMEOUT_MS)
    send()
      .then(resolve, reject)
      .finally(() => clearTimeout(timer))
  })
}

async function deliver(lane: Lane, onvif: Send, native: Send, isCurrent: () => boolean): Promise<void> {
  if (lane.prefersNative) {
    try {
      return await withTimeout(native)
    } catch {
      lane.prefersNative = false
    }
    if (!isCurrent()) return
  }
  try {
    return await withTimeout(onvif)
  } catch (error) {
    if (!isDropped(error)) throw error
  }
  if (!isCurrent()) return
  try {
    await withTimeout(native)
    lane.prefersNative = true
    return
  } catch {
    // resta repetir o ONVIF
  }
  if (isCurrent()) await withTimeout(onvif)
}

async function deliverStop(lane: Lane, onvif: Send, native: Send, isCurrent: () => boolean): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await deliver(lane, onvif, native, () => true)
    } catch (error) {
      if (!isDropped(error) || attempt === STOP_ATTEMPTS) throw error
    }
    await delay(STOP_RETRY_MS)
    if (!isCurrent()) return
  }
}

function laneOf(id: string): Lane {
  const lane = lanes.get(id) ?? { queue: Promise.resolve(), latest: 0, prefersNative: false }
  lanes.set(id, lane)
  return lane
}

function explain(error: unknown): never {
  throw isDropped(error) ? new Error('A câmera não aceitou o comando de movimento. Tente de novo.') : error
}

// Em fila: o "parar" não pode chegar à câmera antes do "mover".
export function sendPtz(id: string, action: 'move' | 'stop', onvif: Send, native: Send): Promise<void> {
  const lane = laneOf(id)
  const turn = ++lane.latest
  const run = action === 'stop' ? deliverStop : deliver
  const result = lane.queue
    .then(() => run(lane, onvif, native, () => lane.latest === turn))
    .catch(explain)
  lane.queue = result.catch(() => undefined)
  return result
}

async function moveBriefly(id: string, move: Send, stop: Send, elapsed: Promise<unknown>): Promise<void> {
  const moving = move()
  const turn = laneOf(id).latest
  try {
    await moving
    await elapsed
  } finally {
    // Se outro comando chegou, o movimento agora é dele. Num erro a câmera pode ter começado a girar.
    if (laneOf(id).latest === turn) await stop()
  }
}

/** Move por um instante. O "parar" sai daqui para não depender de a tela continuar aberta. */
export async function nudgePtz(id: string, ms: number, move: Send, stop: Send): Promise<void> {
  await endNudges(id)
  let finishEarly = () => {}
  const interrupted = new Promise<void>((resolve) => {
    finishEarly = resolve
  })
  const done = moveBriefly(id, move, stop, Promise.race([delay(ms), interrupted]))
  const nudge = { finishEarly, done }
  nudges.set(id, nudge)
  try {
    await done
  } finally {
    if (nudges.get(id) === nudge) nudges.delete(id)
  }
}

export const hasNudges = () => nudges.size > 0

/** Encerra já os toques em andamento, de uma câmera ou de todas, e espera o "parar" sair. */
export async function endNudges(id?: string): Promise<void> {
  const pending = [...nudges].filter(([key]) => id === undefined || key === id)
  if (pending.length === 0) return
  pending.forEach(([, nudge]) => nudge.finishEarly())
  await Promise.race([Promise.allSettled(pending.map(([, nudge]) => nudge.done)), delay(END_TIMEOUT_MS)])
  for (const [key, nudge] of pending) if (nudges.get(key) === nudge) nudges.delete(key)
}

/** Na mesma fila dos movimentos, sem repetir se falhar. */
export function queuePtz<T>(id: string, run: () => Promise<T>): Promise<T> {
  const lane = laneOf(id)
  const result = lane.queue.then(run).catch(explain)
  lane.queue = result.catch(() => undefined)
  return result
}

export function forgetPtz(id: string): void {
  lanes.delete(id)
}
