function box(type, ...parts) {
  const body = Buffer.concat(parts)
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length + 8)
  head.write(type, 4, 'latin1')
  return Buffer.concat([head, body])
}

const u32 = (...values) => {
  const data = Buffer.alloc(values.length * 4)
  values.forEach((value, i) => data.writeUInt32BE(value, i * 4))
  return data
}

const VIDEO = 1
const AUDIO = 2
const CLOCK = { [VIDEO]: 90_000, [AUDIO]: 8000 }

const trak = (track, kind) =>
  box(
    'trak',
    box('tkhd', u32(0, 0, 0, track)),
    box('mdia', box('mdhd', u32(0, 0, 0, CLOCK[track], 0)), box('hdlr', u32(0, 0), Buffer.from(kind))),
  )

export const header = ({ audio = false } = {}) =>
  Buffer.concat([box('ftyp', u32(0)), box('moov', trak(VIDEO, 'vide'), ...(audio ? [trak(AUDIO, 'soun')] : []))])

function fragment(track, seconds, duration, flags, bytes) {
  const time = Buffer.alloc(12)
  time[0] = 1
  time.writeBigUInt64BE(BigInt(Math.round(seconds * CLOCK[track])), 4)
  const tfhd = box('tfhd', u32(0x20038, track, Math.round(duration * CLOCK[track]), bytes, flags))
  return Buffer.concat([box('moof', box('traf', tfhd, box('tfdt', time))), box('mdat', Buffer.alloc(bytes))])
}

export const video = (seconds, { key = false, duration = 0.5, bytes = 10 } = {}) =>
  fragment(VIDEO, seconds, duration, key ? 0x2000000 : 0x1010000, bytes)

export const sound = (seconds) => fragment(AUDIO, seconds, 0.5, 0x2000000, 4)

/** Dois quadros por segundo, com um quadro inteiro a cada 2 s. */
export const footage = (from, to, options) =>
  Array.from({ length: (to - from) * 2 }, (_, i) => video(from + i / 2, { key: i % 4 === 0, ...options }))
