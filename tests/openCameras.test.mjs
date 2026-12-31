import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSource } from './loadSource.mjs'

const { findOpenPlayer } = await loadSource('../src/openCameras.ts')

const players = [
  { key: 'a', host: '10.0.0.4' },
  { key: 'b', host: '10.0.0.7' },
  { key: 'vazio', host: '' },
]

test('reconhece pelo IP a câmera que já está na tela', () => {
  assert.equal(findOpenPlayer({ host: '10.0.0.7' }, players), 'b')
  assert.equal(findOpenPlayer({ host: ' 10.0.0.7 ' }, players), 'b')
  assert.equal(findOpenPlayer({ host: '10.0.0.9' }, players), undefined)
})

test('reconhece pelo número de série a câmera que mudou de IP', () => {
  assert.equal(findOpenPlayer({ host: '10.0.0.9', playerId: 'a' }, players), 'a')
  assert.equal(findOpenPlayer({ host: '10.0.0.7', playerId: 'a' }, players), 'a')
  assert.equal(findOpenPlayer({ host: '10.0.0.9', playerId: 'removido' }, players), undefined)
})

test('player vazio ou o próprio player não contam como repetidos', () => {
  assert.equal(findOpenPlayer({ host: '' }, players), undefined)
  assert.equal(findOpenPlayer({ host: '10.0.0.7' }, players, 'b'), undefined)
})

test('outra câmera que recebeu o IP antigo não conta como repetida', () => {
  const offline = [{ key: 'a', host: '10.0.0.4', serial: 'SERIE-A' }]
  assert.equal(findOpenPlayer({ host: '10.0.0.4', serial: 'SERIE-B' }, offline), undefined)
  assert.equal(findOpenPlayer({ host: '10.0.0.4', serial: 'SERIE-A' }, offline), 'a')
  assert.equal(findOpenPlayer({ host: '10.0.0.4' }, offline), 'a')
})
