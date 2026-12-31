import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSource } from './loadSource.mjs'

const { nextSegment, positionAt, positionOf, segmentAt, totalSeconds } = await loadSource('../src/timeline.ts')

const segments = [
  { id: 4, startedAt: 10_000, seconds: 6 },
  { id: 5, startedAt: 16_000, seconds: 5 },
  { id: 6, startedAt: 60_000, seconds: 8 },
]

test('soma trechos de duração diferente', () => {
  assert.equal(totalSeconds(segments), 19)
  assert.equal(totalSeconds([]), 0)
})

test('acha o trecho de cada posição da barra', () => {
  assert.deepEqual(segmentAt(segments, 0), { id: 4, offset: 0 })
  assert.deepEqual(segmentAt(segments, 6), { id: 5, offset: 0 })
  assert.deepEqual(segmentAt(segments, 12.5), { id: 6, offset: 1.5 })
  assert.deepEqual(segmentAt(segments, 50), { id: 6, offset: 8 })
  assert.equal(segmentAt([], 3), null)
})

test('continua no trecho seguinte, mesmo que os do meio tenham sido apagados', () => {
  assert.equal(nextSegment(segments, 4)?.id, 5)
  assert.equal(nextSegment(segments, 1)?.id, 4)
  assert.equal(nextSegment(segments, 6), undefined)
})

test('converte trecho em posição', () => {
  assert.equal(positionOf(segments, 6, 2), 13)
  assert.equal(positionOf(segments, null, 2), 0)
})

test('marca o movimento no lugar certo, mesmo com queda no meio', () => {
  assert.equal(positionAt(segments, 18_000), 8)
  assert.equal(positionAt(segments, 40_000), 11)
  assert.equal(positionAt(segments, 9000), null)
})
