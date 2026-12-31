import assert from 'node:assert/strict'
import test from 'node:test'
import presets from '../dist-electron/presets.js'

const { savePosition, goToPosition, removePosition } = presets

function setup({ saved = [], native = true, hasOnvif = true, onvif = {} } = {}) {
  const log = []
  let list = saved
  return {
    log,
    list: () => list,
    store: { read: () => list, write: (next) => (list = next) },
    camera: {
      isNativeReady: () => native,
      hasOnvif: () => hasOnvif,
      native: async (action, slot) => void log.push([action, slot]),
      onvif: {
        save: async () => 'token-7',
        goTo: async (token) => void log.push(['onvif goTo', token]),
        remove: async (token) => void log.push(['onvif remove', token]),
        ...onvif,
      },
    },
  }
}

test('salva na primeira vaga livre do protocolo nativo', async () => {
  const s = setup({ saved: [{ token: 'dvrip:20', name: 'Portão' }, { token: 'dvrip:22', name: 'Rua' }] })
  await savePosition(s.camera, s.store, '  Garagem ')
  assert.deepEqual(s.log, [['SetPreset', 21]])
  assert.deepEqual(s.list().at(-1), { token: 'dvrip:21', name: 'Garagem' })
})

test('sem protocolo nativo usa o ONVIF', async () => {
  const s = setup({ native: false })
  await savePosition(s.camera, s.store, 'Portão')
  assert.deepEqual(s.list(), [{ token: 'token-7', name: 'Portão' }])
  await goToPosition(s.camera, s.store, 'token-7')
  assert.deepEqual(s.log, [['onvif goTo', 'token-7']])
})

test('volta para a posição pelo protocolo em que ela foi salva', async () => {
  const s = setup({ saved: [{ token: 'dvrip:23', name: 'Rua' }] })
  await goToPosition(s.camera, s.store, 'dvrip:23')
  assert.deepEqual(s.log, [['GotoPreset', 23]])
})

test('posição salva pelo ONVIF pede para salvar de novo quando a câmera está só no protocolo nativo', async () => {
  const s = setup({ saved: [{ token: 'token-7', name: 'Rua' }], hasOnvif: false })
  await assert.rejects(goToPosition(s.camera, s.store, 'token-7'), /salve a posição de novo/i)
  assert.deepEqual(s.log, [])
  await removePosition(s.camera, s.store, 'token-7')
  assert.deepEqual(s.list(), [])
})

test('recusa nome vazio, posição desconhecida e excesso de posições', async () => {
  const full = Array.from({ length: 8 }, (_, i) => ({ token: `dvrip:${20 + i}`, name: `P${i}` }))
  const s = setup({ saved: full })
  await assert.rejects(savePosition(s.camera, s.store, 'Mais uma'), /8 posições/)
  await assert.rejects(savePosition(setup().camera, setup().store, '   '), /nome/)
  await assert.rejects(goToPosition(s.camera, s.store, 'dvrip:99'), /não encontrada/)
  assert.deepEqual(s.log, [])
})

test('não guarda a posição se a câmera recusar', async () => {
  const s = setup()
  s.camera.native = () => Promise.reject(new Error('recusou'))
  await assert.rejects(savePosition(s.camera, s.store, 'Portão'), /recusou/)
  assert.deepEqual(s.list(), [])
})

test('apaga do app mesmo com a câmera fora do ar', async () => {
  const s = setup({ saved: [{ token: 'dvrip:20', name: 'Portão' }] })
  s.camera.native = () => Promise.reject(new Error('fora do ar'))
  await removePosition(s.camera, s.store, 'dvrip:20')
  assert.deepEqual(s.list(), [])
})
