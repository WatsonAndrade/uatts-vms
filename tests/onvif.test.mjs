import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import onvif from '../dist-electron/onvif.js'

const library = createRequire(import.meta.url)('onvif')

// A biblioteca converte para número os identificadores que só têm dígitos.
function fakeCam(t, token) {
  const original = library.Cam
  t.after(() => (library.Cam = original))
  library.Cam = class {
    profiles = []
    constructor(_options, ready) {
      setImmediate(() => ready.call(this, null))
    }
    getDeviceInformation(cb) {
      cb(null, { manufacturer: 'Teste', model: 'X' })
    }
    setPreset({ presetName }, cb) {
      this.saved = presetName
      cb(null)
    }
    getPresets(_options, cb) {
      cb(null, token === undefined ? {} : { [this.saved]: token })
    }
  }
}

test('posição com identificador numérico é guardada como texto', async (t) => {
  for (const [id, token] of [['n1', 1], ['n0', 0]]) {
    fakeCam(t, token)
    await onvif.connectCamera(id, '127.0.0.1', 80, 'admin', 'teste', () => true)
    assert.equal(await onvif.savePtzPreset(id, 'perfil'), String(token))
  }
})

test('avisa quando a câmera não guarda a posição', async (t) => {
  fakeCam(t, undefined)
  await onvif.connectCamera('n2', '127.0.0.1', 80, 'admin', 'teste', () => true)
  await assert.rejects(onvif.savePtzPreset('n2', 'perfil'), /não salvou/)
})
