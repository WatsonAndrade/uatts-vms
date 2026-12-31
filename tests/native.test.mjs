import assert from 'node:assert/strict'
import test from 'node:test'
import dvrip from '../dist-electron/dvrip.js'
import native from '../dist-electron/native.js'
import { fakeCamera } from './fakeCamera.mjs'

const { connectNative, disconnectNative, isNativeOnly, nativeStreamUri } = native
const current = () => true
const connect = (id, pass = 'teste') => connectNative(id, '127.0.0.1', 'admin', pass, current)

test('entra pela porta nativa e oferece as duas qualidades', async (t) => {
  await fakeCamera(t, { port: dvrip.DVRIP_PORT, model: 'XM530' })
  const info = await connect('nat1')
  assert.equal(info.model, 'XM530')
  assert.equal(info.port, 34567)
  assert.deepEqual(info.profiles, [
    { token: 'dvrip-0-0', name: 'principal' },
    { token: 'dvrip-0-1', name: 'secundário' },
  ])
  assert.equal(isNativeOnly('nat1'), true)
  disconnectNative('nat1')
  assert.equal(isNativeOnly('nat1'), false)
})

test('endereço do vídeo protege caracteres especiais da senha e recusa perfil inválido', async (t) => {
  await fakeCamera(t, { port: dvrip.DVRIP_PORT })
  await connect('nat2', 'a@b:c/#?')
  assert.equal(nativeStreamUri('nat2', 'dvrip-0-1'), 'dvrip://admin:a%40b%3Ac%2F%23%3F@127.0.0.1:34567?channel=0&subtype=1')
  assert.throws(() => nativeStreamUri('nat2', 'dvrip-0-1&x=1'), /não conectada/)
  assert.throws(() => nativeStreamUri('outra', 'dvrip-0-0'), /não conectada/)
})

test('câmera com várias lentes ou gravador lista um perfil por canal', async (t) => {
  await fakeCamera(t, { port: dvrip.DVRIP_PORT, login: { Ret: 100, SessionID: '0x7', ChannelNum: 2 } })
  const { profiles } = await connect('nat3')
  assert.equal(profiles.length, 4)
  assert.deepEqual(profiles[2], { token: 'dvrip-1-0', name: 'canal 2 principal' })
})

test('explica senha recusada e firmware criptografado', async (t) => {
  await t.test('senha', async (t) => {
    await fakeCamera(t, { port: dvrip.DVRIP_PORT, login: { Ret: 203 } })
    await assert.rejects(connect('nat4'), /Usuário ou senha recusados.*203/)
  })
  await t.test('criptografia', async (t) => {
    await fakeCamera(t, { port: dvrip.DVRIP_PORT, encrypted: true })
    await assert.rejects(connect('nat4'), /criptografada/)
  })
  assert.equal(isNativeOnly('nat4'), false)
})

test('com vários canais, PTZ avisa que não está disponível em vez de insistir', async (t) => {
  const camera = await fakeCamera(t, { login: { Ret: 100, SessionID: '0x7', ChannelNum: 2 } })
  let stop
  const listener = await new Promise((resolve) => {
    const created = dvrip.listenAlarms({ host: '127.0.0.1', port: camera.port, user: 'admin', pass: 'teste' }, () => resolve(created))
    stop = created.stop
  })
  t.after(stop)
  await assert.rejects(listener.ptz(1, 0, 0), /não disponíveis/)
})
