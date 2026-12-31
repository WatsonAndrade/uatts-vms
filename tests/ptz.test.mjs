import assert from 'node:assert/strict'
import test from 'node:test'
import ptz from '../dist-electron/ptz.js'

const { sendPtz } = ptz
const hangUp = () => Promise.reject(new Error('socket hang up'))

function recorder() {
  const log = []
  const step = (label, run = async () => undefined) => async () => {
    log.push(label)
    await run()
  }
  return { log, step }
}

test('câmera que responde ao ONVIF nunca usa o protocolo nativo', async () => {
  const { log, step } = recorder()
  await sendPtz('a', 'move', step('onvif'), step('nativo'))
  assert.deepEqual(log, ['onvif'])
})

test('conexão derrubada passa para o protocolo nativo e continua nele', async () => {
  const { log, step } = recorder()
  await sendPtz('b', 'move', step('onvif', hangUp), step('nativo'))
  await sendPtz('b', 'move', step('onvif', hangUp), step('nativo'))
  assert.deepEqual(log, ['onvif', 'nativo', 'nativo'])
})

test('sem protocolo nativo tenta o ONVIF de novo e explica a falha', async () => {
  const { log, step } = recorder()
  await assert.rejects(sendPtz('c', 'move', step('onvif', hangUp), step('nativo', hangUp)), /não aceitou o comando de movimento/)
  assert.deepEqual(log, ['onvif', 'nativo', 'onvif'])
})

test('recusa explícita da câmera não é repetida', async () => {
  const { log, step } = recorder()
  const refuse = () => Promise.reject(new Error('NotAuthorized'))
  await assert.rejects(sendPtz('d', 'move', step('onvif', refuse), step('nativo')), /NotAuthorized/)
  assert.deepEqual(log, ['onvif'])
})

test('o parar espera o mover terminar, mesmo que o mover falhe', async () => {
  const { log, step } = recorder()
  const slowRefusal = async () => {
    await new Promise((r) => setTimeout(r, 30))
    log.push('mover terminou')
    throw new Error('NotAuthorized')
  }
  const move = sendPtz('e', 'move', step('mover', slowRefusal), step('nativo'))
  const stop = sendPtz('e', 'stop', step('parar'), step('nativo'))
  await assert.rejects(move)
  await stop
  assert.deepEqual(log, ['mover', 'mover terminou', 'parar'])
})

test('soltar o botão cancela as tentativas do mover', async () => {
  const { log, step } = recorder()
  const move = sendPtz('f', 'move', step('mover', hangUp), step('mover nativo'))
  const stop = sendPtz('f', 'stop', step('parar'), step('parar nativo'))
  await Promise.all([move, stop])
  assert.deepEqual(log, ['mover', 'parar'])
})

test('mover sem resposta não segura o parar', async () => {
  const { log, step } = recorder()
  const move = sendPtz('g', 'move', step('mover', () => new Promise(() => undefined)), step('nativo'))
  await new Promise((r) => setTimeout(r, 20))
  const startedAt = Date.now()
  await sendPtz('g', 'stop', step('parar'), step('nativo'))
  await move
  assert.deepEqual(log, ['mover', 'parar'])
  assert.ok(Date.now() - startedAt < 2500)
})

test('o parar insiste até a câmera aceitar', async () => {
  const { log, step } = recorder()
  let failures = 4
  const flaky = () => (failures-- > 0 ? hangUp() : Promise.resolve())
  await sendPtz('h', 'stop', step('onvif', flaky), step('nativo', flaky))
  assert.ok(log.length >= 5, log.join())
})
