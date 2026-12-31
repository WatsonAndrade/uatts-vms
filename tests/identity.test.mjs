import assert from 'node:assert/strict'
import test from 'node:test'
import identity from '../dist-electron/identity.js'

const { canSavePresets, identityOf, presetsOf, withAlias, withDevice } = identity
const DEVICE = { serial: 'SERIE-A', name: 'camera_a' }
const known = withDevice({ host: '10.0.0.2' }, DEVICE)

test('apelido não apaga o nome verdadeiro nem o número de série', () => {
  assert.deepEqual(identityOf(withAlias(known, '  Portão  ')), { alias: 'Portão', deviceName: 'camera_a', serial: 'SERIE-A' })
})

test('apelido vazio volta ao nome verdadeiro', () => {
  const renamed = withAlias(withAlias(known, 'Portão'), '   ')
  assert.deepEqual(identityOf(renamed), { alias: '', deviceName: 'camera_a', serial: 'SERIE-A' })
})

test('apelido acompanha a câmera que mudou de IP', () => {
  const moved = { ...withAlias(known, 'Portão'), host: '10.0.0.9' }
  assert.equal(identityOf(moved).alias, 'Portão')
})

test('apelido não passa para outra câmera e volta quando a dona volta', () => {
  const renamed = withAlias(known, 'Portão')
  const other = withDevice({ ...renamed, host: '10.0.0.7' }, { serial: 'SERIE-B', name: 'camera_b' })
  assert.deepEqual(identityOf(other), { alias: '', deviceName: 'camera_b', serial: 'SERIE-B' })
  assert.equal(identityOf(withDevice(other, DEVICE)).alias, 'Portão')
})

test('apelido dado antes da identificação passa a seguir o número de série', () => {
  const early = withAlias({ host: '10.0.0.2' }, 'Portão')
  assert.equal(identityOf(early).alias, 'Portão')
  const moved = { ...withDevice(early, DEVICE), host: '10.0.0.9' }
  assert.equal(identityOf(moved).alias, 'Portão')
})

test('câmera sem número de série perde o apelido ao trocar de IP', () => {
  assert.equal(identityOf({ ...withAlias({ host: '10.0.0.2' }, 'Portão'), host: '10.0.0.7' }).alias, '')
})

test('posições somem em outra câmera e voltam quando a dona volta', () => {
  const presets = [{ token: 'dvrip:20', name: 'Frente' }]
  const owner = { ...known, presets, presetsSerial: 'SERIE-A' }
  const other = withDevice(owner, { serial: 'SERIE-B', name: 'camera_b' })
  assert.deepEqual(presetsOf(other), [])
  assert.deepEqual(presetsOf(withDevice(other, DEVICE)), presets)
})

test('posição salva antes da identificação não passa para outra câmera', () => {
  const presets = [{ token: 'dvrip:20', name: 'Frente' }]
  const identified = withDevice({ host: '10.0.0.2', presets }, DEVICE)
  assert.deepEqual(presetsOf(identified), presets)
  assert.deepEqual(presetsOf(withDevice(identified, { serial: 'SERIE-B', name: 'camera_b' })), [])
})

test('câmera ainda não identificada não substitui posições de outra', () => {
  const presets = [{ token: 'dvrip:20', name: 'Frente' }]
  assert.equal(canSavePresets({ host: '10.0.0.9', presets, presetsSerial: 'SERIE-A' }), false)
  assert.equal(canSavePresets({ host: '10.0.0.9' }), true)
  assert.equal(canSavePresets({ ...known, presets, presetsSerial: 'SERIE-A' }), true)
})
