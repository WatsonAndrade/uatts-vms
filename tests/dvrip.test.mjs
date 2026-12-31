import assert from 'node:assert/strict'
import test from 'node:test'
import alarms from '../dist-electron/alarms.js'
import dvrip from '../dist-electron/dvrip.js'
import { fakeCamera, frame } from './fakeCamera.mjs'

const { listenAlarms, sofiaHash } = dvrip
const TIMING = { holdMs: 40, retryMs: 30 }

const alarm = (Event, Status) => frame(1504, { Name: 'AlarmInfo', AlarmInfo: { Channel: 0, Event, Status } })

function listen(t, port) {
  const states = []
  const waiting = new Set()
  const { stop, ptz, preset, config } = listenAlarms({ host: '127.0.0.1', port, user: 'admin', pass: 'teste' }, (state) => {
    states.push(state)
    waiting.forEach((check) => check(state))
  }, TIMING)
  t.after(stop)
  const until = (matches) =>
    new Promise((resolve, reject) => {
      if (states.length && matches(states.at(-1))) return resolve(states.at(-1))
      const timer = setTimeout(() => reject(new Error(`sem estado esperado: ${JSON.stringify(states)}`)), 3000)
      const check = (state) => {
        if (!matches(state)) return
        clearTimeout(timer)
        waiting.delete(check)
        resolve(state)
      }
      waiting.add(check)
    })
  return { states, until, stop, ptz, preset, config }
}

test('hash da senha vazia confere com o valor conhecido do protocolo', () => {
  assert.equal(sofiaHash(''), 'tlJwpbo6')
})

test('envia o hash, nunca a senha', async (t) => {
  const camera = await fakeCamera(t)
  await listen(t, camera.port).until((s) => s.status === 'listening')
  assert.equal(camera.logins[0].PassWord, sofiaHash('teste'))
  assert.ok(!JSON.stringify(camera.logins[0]).includes('teste'))
})

test('só confia na câmera depois do primeiro aviso', async (t) => {
  const camera = await fakeCamera(t)
  const { until } = listen(t, camera.port)
  assert.equal((await until((s) => s.status === 'listening')).proven, false)
  camera.socket.write(alarm('VideoMotion', 'Start'))
  assert.deepEqual(await until((s) => s.motion), { status: 'listening', proven: true, motion: true, person: false })
  camera.socket.write(alarm('VideoMotion', 'Stop'))
  assert.equal((await until((s) => !s.motion)).proven, true)
})

test('identifica pessoa e só encerra quando todos os eventos terminam', async (t) => {
  const camera = await fakeCamera(t)
  const { until } = listen(t, camera.port)
  await until((s) => s.status === 'listening')
  camera.socket.write(Buffer.concat([alarm('VideoMotion', 'Start'), alarm('HumanDetect', 'Start'), alarm('VideoMotion', 'Stop')]))
  assert.equal((await until((s) => s.person)).motion, true)
  await new Promise((r) => setTimeout(r, TIMING.holdMs * 2))
  assert.equal((await until(() => true)).motion, true)
  camera.socket.write(alarm('HumanDetect', 'Stop'))
  await until((s) => !s.motion && !s.person)
})

test('ignora eventos que não são movimento', async (t) => {
  const camera = await fakeCamera(t)
  const { states, until } = listen(t, camera.port)
  await until((s) => s.status === 'listening')
  camera.socket.write(alarm('StorageFailure', 'Start'))
  await new Promise((r) => setTimeout(r, 50))
  assert.equal(states.at(-1).proven, false)
})

test('monta eventos que chegam partidos em vários pacotes', async (t) => {
  const camera = await fakeCamera(t)
  const { until } = listen(t, camera.port)
  await until((s) => s.status === 'listening')
  const packet = alarm('VideoMotion', 'Start')
  camera.socket.write(packet.subarray(0, 9))
  await new Promise((r) => setTimeout(r, 20))
  camera.socket.write(packet.subarray(9))
  await until((s) => s.motion)
})

test('senha recusada não gera nova tentativa', async (t) => {
  const camera = await fakeCamera(t, { login: { Ret: 203 } })
  await listen(t, camera.port).until((s) => s.status === 'refused')
  await new Promise((r) => setTimeout(r, TIMING.retryMs * 4))
  assert.equal(camera.logins.length, 1)
})

test('reconecta quando a conexão cai e apaga o movimento pendente', async (t) => {
  const camera = await fakeCamera(t)
  const { until } = listen(t, camera.port)
  await until((s) => s.status === 'listening')
  camera.socket.write(alarm('VideoMotion', 'Start'))
  await until((s) => s.motion)
  camera.socket.destroy()
  assert.equal((await until((s) => s.status === 'offline')).motion, false)
  await until((s) => s.status === 'listening')
  assert.equal(camera.logins.length, 2)
})

test('informa quando a detecção está desligada na câmera', async (t) => {
  const camera = await fakeCamera(t, { motionEnabled: false })
  await listen(t, camera.port).until((s) => s.status === 'disabled')
})

test('informa quando o firmware exige comunicação criptografada', async (t) => {
  const camera = await fakeCamera(t, { encrypted: true })
  await listen(t, camera.port).until((s) => s.status === 'encrypted')
})

test('gravador com vários canais fica com a detecção local', async (t) => {
  const camera = await fakeCamera(t, { login: { Ret: 100, SessionID: '0x7', ChannelNum: 8 } })
  await listen(t, camera.port).until((s) => s.status === 'unsupported')
})

test('parar encerra a conexão e não avisa mais nada', async (t) => {
  const camera = await fakeCamera(t)
  const { states, until, stop } = listen(t, camera.port)
  await until((s) => s.status === 'listening')
  const closed = new Promise((resolve) => camera.socket.once('close', resolve))
  stop()
  await closed
  await new Promise((r) => setTimeout(r, TIMING.retryMs * 3))
  assert.equal(states.at(-1).status, 'listening')
  assert.equal(camera.logins.length, 1)
})

test('evento malformado não derruba o app', async (t) => {
  const camera = await fakeCamera(t)
  const { until } = listen(t, camera.port)
  await until((s) => s.status === 'listening')
  camera.socket.write(alarm({ toString: 1, valueOf: 1 }, 'Start'))
  camera.socket.write(alarm('VideoMotion', 'Start'))
  await until((s) => s.motion)
})

test('intervalo de keepalive absurdo não inunda a câmera', async (t) => {
  const camera = await fakeCamera(t, { login: { Ret: 100, SessionID: '0x7', ChannelNum: 1, AliveInterval: -1 } })
  await listen(t, camera.port).until((s) => s.status === 'listening')
  await new Promise((r) => setTimeout(r, 100))
  assert.equal(camera.keepAlives, 0)
})

test('reconectar o vídeo com o mesmo login mantém a escuta; login novo a substitui', async (t) => {
  const camera = await fakeCamera(t, { port: dvrip.DVRIP_PORT })
  const sent = []
  const page = { isDestroyed: () => false, send: (_channel, _id, state) => sent.push(state) }
  const waitFor = async (matches) => {
    for (let i = 0; i < 100 && !matches(); i++) await new Promise((r) => setTimeout(r, 20))
    assert.ok(matches(), JSON.stringify(sent))
  }
  const login = { host: '127.0.0.1', user: 'admin', pass: 'teste' }
  t.after(() => alarms.stopAlarms('p1'))

  alarms.startAlarms('p1', login, page)
  alarms.startAlarms('p1', login, page) // ainda durante o primeiro login
  await waitFor(() => sent.at(-1)?.status === 'listening')
  camera.socket.write(alarm('VideoMotion', 'Start'))
  await waitFor(() => sent.at(-1).motion)
  alarms.startAlarms('p1', login, page)
  assert.equal(sent.at(-1).proven, true)
  assert.equal(camera.logins.length, 1)

  alarms.startAlarms('p1', { ...login, pass: 'nova' }, page)
  assert.equal(sent.at(-1).motion, false)
  await waitFor(() => camera.logins.length === 2)
})

test('move e para a câmera pelo protocolo nativo', async (t) => {
  const camera = await fakeCamera(t)
  const { until, ptz } = listen(t, camera.port)
  await assert.rejects(ptz(1, 0, 0), /indisponível/) // ainda não conectou
  await until((s) => s.status === 'listening')
  await ptz(-0.5, 0, 0)
  await ptz(1, 1, 0)
  await ptz(0, 0, -1)
  await ptz(0, 0, 0)
  await ptz(NaN, NaN, NaN)
  const sent = camera.ptz.map(({ Command, Parameter }) => [Command, Parameter.Preset, Parameter.Step])
  assert.deepEqual(sent, [
    ['DirectionLeft', 65535, 4],
    ['DirectionRightUp', 65535, 8],
    ['ZoomWide', 65535, 8],
    ['DirectionUp', -1, 1],
    ['DirectionUp', -1, 1],
  ])
})

test('salva e chama posições pelo protocolo nativo', async (t) => {
  const camera = await fakeCamera(t)
  const { until, preset } = listen(t, camera.port)
  await assert.rejects(preset('GotoPreset', 20), /indisponível/)
  await until((s) => s.status === 'listening')
  await preset('SetPreset', 20)
  await preset('GotoPreset', 20)
  assert.deepEqual(camera.ptz.map(({ Command, Parameter }) => [Command, Parameter.Preset]), [['SetPreset', 20], ['GotoPreset', 20]])
})

test('lê ajustes ao mesmo tempo sem trocar as respostas', async (t) => {
  const camera = await fakeCamera(t, { configs: { A: { valor: 1 }, B: { valor: 2 }, Vazio: [null] } })
  const { until, config } = listen(t, camera.port)
  await until((s) => s.status === 'listening')
  const read = await Promise.all(['A', 'B', 'Vazio', 'Inexistente'].map((name) => config.read(name)))
  assert.deepEqual(read, [{ valor: 1 }, { valor: 2 }, null, null])
  assert.deepEqual(await config.ability('SystemFunction'), { OtherFunction: { SupportDetectTrack: true } })
})

test('gravar um ajuste atualiza o estado do alarme', async (t) => {
  const camera = await fakeCamera(t, { motionEnabled: false })
  const { until, config } = listen(t, camera.port)
  await until((s) => s.status === 'disabled')
  await config.write('Detect.MotionDetect.[0]', { Enable: true })
  await until((s) => s.status === 'listening')
  assert.deepEqual(camera.writes[0]['Detect.MotionDetect.[0]'], { Enable: true })
  camera.silentConfig = true // gravou, mas a releitura do alarme falha
  await config.write('Detect.MotionDetect.[0]', { Enable: true })
  camera.silentConfig = false
  await assert.rejects(config.write('Recusa', {}), /recusou/)
})
