import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import test from 'node:test'

const { createUpdates } = createRequire(import.meta.url)('../dist-electron/updates.js')

function setup({ check, download = async () => {} } = {}) {
  const updater = new EventEmitter()
  const installs = []
  updater.checkForUpdates = check ?? (async () => ({ isUpdateAvailable: true, updateInfo: { version: '0.2.0' } }))
  updater.downloadUpdate = download
  updater.quitAndInstall = (...args) => installs.push(args)
  const seen = []
  const updates = createUpdates(updater, '0.1.0', (state) => seen.push(state))
  return { updater, updates, installs, seen }
}

test('avisa quando existe versão nova', async () => {
  const { updates } = setup()
  await updates.check()
  assert.deepEqual(updates.state(), { current: '0.1.0', version: '0.2.0', status: 'available', percent: 0, error: '' })
})

test('diz que já está na versão mais nova', async () => {
  const { updates } = setup({ check: async () => ({ isUpdateAvailable: false, updateInfo: { version: '0.1.0' } }) })
  await updates.check()
  assert.equal(updates.state().status, 'latest')
  assert.equal(updates.state().version, '')
})

test('baixa, mostra o progresso e instala reabrindo o app', async () => {
  const { updates, updater, installs, seen } = setup({
    download: async () => updater.emit('download-progress', { percent: 41.7 }),
  })
  await updates.check()
  await updates.install()
  assert.ok(seen.some((s) => s.status === 'downloading' && s.percent === 42))
  assert.equal(updates.state().status, 'installing')
  assert.deepEqual(installs, [[true, true]])
})

test('sem versão nova, instalar não faz nada', async () => {
  const { updates, installs } = setup()
  await updates.install()
  assert.equal(updates.state().status, 'idle')
  assert.deepEqual(installs, [])
})

test('download que falha mantém o botão para tentar de novo', async () => {
  const { updates, installs } = setup({ download: async () => Promise.reject(new Error('net::ERR')) })
  await updates.check()
  await updates.install()
  assert.equal(updates.state().status, 'available')
  assert.match(updates.state().error, /baixar/)
  assert.deepEqual(installs, [])
})

test('busca sem internet não esconde a versão nova já encontrada', async () => {
  let online = true
  const { updates } = setup({
    check: async () => {
      if (!online) throw new Error('net::ERR_INTERNET_DISCONNECTED')
      return { isUpdateAvailable: true, updateInfo: { version: '0.2.0' } }
    },
  })
  await updates.check()
  online = false
  await updates.check()
  assert.equal(updates.state().status, 'available')
  assert.equal(updates.state().version, '0.2.0')
})

test('instalador que não abre devolve o botão', async () => {
  const { updates, updater } = setup()
  await updates.check()
  await updates.install()
  updater.emit('error', new Error('spawn EACCES'))
  assert.equal(updates.state().status, 'available')
  assert.match(updates.state().error, /instalar/)
})
