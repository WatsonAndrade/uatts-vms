import assert from 'node:assert/strict'
import test from 'node:test'
import fmp4 from '../dist-electron/fmp4.js'
import history from '../dist-electron/history.js'
import { footage, header, sound, video } from './fakeMp4.mjs'

const { createReader } = fmp4
const { createHistory, keepRecording } = history

function setup() {
  const states = []
  const recorder = createHistory((state) => states.push(state), () => 1000)
  return { recorder, last: () => states.at(-1) }
}

function parse(mp4) {
  const fragments = []
  createReader(() => undefined, (fragment) => fragments.push(fragment))(mp4)
  return fragments
}

test('lê quadros que chegam picados pela rede', () => {
  const data = Buffer.concat([header({ audio: true }), video(3, { key: true }), sound(3), video(3.5)])
  const headers = []
  const fragments = []
  const read = createReader((h) => headers.push(h), (f) => fragments.push(f))
  for (let i = 0; i < data.length; i += 7) read(data.subarray(i, i + 7))

  assert.equal(headers.length, 1)
  assert.equal(headers[0].hasAudio, true)
  assert.deepEqual(fragments.map((f) => [f.track, f.time, f.isKeyframe]), [
    [1, 270_000, true],
    [2, 24_000, true],
    [1, 315_000, false],
  ])
})

test('recusa dados que não são MP4', () => {
  assert.throws(() => createReader(() => undefined, () => undefined)(Buffer.alloc(16)), /MP4 inválido/)
})

test('corta em quadro inteiro, depois de 5 segundos', () => {
  const { recorder, last } = setup()
  recorder.begin()(Buffer.concat([header(), ...footage(0, 14)]))
  assert.deepEqual(last().segments, [
    { id: 0, startedAt: 1000, seconds: 6 },
    { id: 1, startedAt: 1000, seconds: 6 },
  ])
})

test('espera um quadro inteiro para começar', () => {
  const { recorder } = setup()
  recorder.begin()(Buffer.concat([header(), video(0), video(0.5), video(1, { key: true }), video(1.5)]))
  assert.equal(recorder.takes()[0].fragments.length, 2)
})

test('cada trecho começa no zero e descarta som anterior', () => {
  const { recorder } = setup()
  const write = recorder.begin()
  write(Buffer.concat([header({ audio: true }), ...footage(100, 106), video(106, { key: true }), sound(105.8), sound(106.5)]))
  recorder.end()
  assert.deepEqual(parse(recorder.read(1)).map((f) => [f.track, f.time]), [
    [1, 0],
    [2, 4000],
  ])
  assert.equal(recorder.read(99), null)
})

test('guarda 5 minutos e apaga o mais antigo', () => {
  const { recorder, last } = setup()
  recorder.begin()(Buffer.concat([header(), ...footage(0, 400)]))
  const total = last().segments.reduce((sum, s) => sum + s.seconds, 0)
  assert.ok(total >= 300 && total < 306, `${total} s`)
  assert.equal(recorder.read(0), null)
})

test('não apaga nada enquanto alguém assiste, e volta aos 5 minutos depois', () => {
  const { recorder, last } = setup()
  const total = () => last().segments.reduce((sum, s) => sum + s.seconds, 0)
  const write = recorder.begin()
  write(Buffer.concat([header(), ...footage(0, 300)]))
  recorder.hold(true)
  write(Buffer.concat(footage(300, 400)))
  assert.ok(total() > 380, `${total()} s`)
  assert.notEqual(recorder.read(0), null)
  recorder.hold(false)
  assert.ok(total() >= 300 && total() < 306, `${total()} s`)
  assert.equal(recorder.read(0), null)
})

test('pausar por muito tempo não enche a memória', () => {
  const { recorder, last } = setup()
  recorder.hold(true)
  const write = recorder.begin()
  write(header())
  for (const frame of footage(0, 80, { bytes: 2 * 1024 * 1024 })) write(frame)
  assert.ok(last().segments.reduce((sum, s) => sum + s.seconds, 0) <= 50)
})

test('vídeo pesado encurta o histórico em vez de encher a memória', () => {
  const { recorder, last } = setup()
  const write = recorder.begin()
  write(header())
  for (const frame of footage(0, 80, { bytes: 2 * 1024 * 1024 })) write(frame)
  const total = last().segments.reduce((sum, s) => sum + s.seconds, 0)
  assert.ok(total > 36 && total <= 50, `${total} s`)
})

test('salva o trecho em gravação e separa o que veio depois de uma queda', () => {
  const { recorder } = setup()
  recorder.begin()(Buffer.concat([header(), ...footage(0, 8)]))
  recorder.end()
  recorder.begin()(Buffer.concat([header(), ...footage(0, 3)]))
  assert.deepEqual(recorder.takes().map((take) => take.fragments.length), [16, 6])
})

test('salto no relógio da câmera começa outro vídeo', () => {
  const { recorder } = setup()
  recorder.begin()(Buffer.concat([header(), ...footage(0, 4), ...footage(60, 62)]))
  assert.deepEqual(recorder.takes().map((take) => take.fragments.length), [8, 4])
})

test('reabre o vídeo quando ele cai e para quando mandam', async () => {
  const { recorder } = setup()
  const stop = new AbortController()
  let opened = 0
  const open = async () => {
    if (++opened === 1) throw new Error('câmera fora do ar')
    stop.abort()
    return [Buffer.concat([header(), ...footage(0, 4)])]
  }
  await keepRecording(recorder, open, stop.signal)
  assert.equal(opened, 2)
  assert.equal(recorder.takes().length, 1)
})
