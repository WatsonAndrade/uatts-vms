import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSource } from './loadSource.mjs'

const { cameraNames } = await loadSource('../src/cameraName.ts')
const camera = { manufacturer: 'H264', model: 'XM530' }
const identity = { alias: '', deviceName: 'camera_a', serial: 'SERIE-A' }

test('sem apelido mostra o modelo, e o nome salvo quando a câmera está desligada', () => {
  assert.equal(cameraNames(identity, camera).title, 'H264 XM530')
  assert.equal(cameraNames(identity, null).title, 'camera_a')
  assert.equal(cameraNames({ alias: '', deviceName: '', serial: '' }, null).title, 'Nova câmera')
})

test('com apelido, o nome verdadeiro continua nos eventos', () => {
  const names = cameraNames({ ...identity, alias: 'Portão' }, camera)
  assert.deepEqual(names, { title: 'Portão', realName: 'camera_a', traceable: 'Portão (camera_a)' })
})

test('câmera sem nome na rede usa o modelo como nome verdadeiro', () => {
  assert.equal(cameraNames({ alias: 'Portão', deviceName: '', serial: '' }, camera).traceable, 'Portão (H264 XM530)')
  assert.equal(cameraNames({ alias: 'Portão', deviceName: '', serial: '' }, null).traceable, 'Portão')
})
