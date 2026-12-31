import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import * as ort from 'onnxruntime-web'
import ptz from '../dist-electron/ptz.js'
import { loadSource } from './loadSource.mjs'

const { START_PACE, getReversed, homeOf, learnNudge, offsetOf, pickPerson, planNudge, redoNudge, saveReversed, setReversed } =
  await loadSource('../src/follow.ts')
const { SCENE_HEIGHT, SCENE_WIDTH, cameraTravel, hasChanged } = await loadSource('../src/scene.ts')
const { PERSON_INPUT_SIZE, decodePeople } = await loadSource('../src/person.ts')
const { endNudges, forgetPtz, hasNudges, nudgePtz, queuePtz, sendPtz } = ptz

const person = (x, y, width = 100, height = 400) => ({ x, y, width, height, score: 0.9 })

test('pessoa à direita e acima do enquadramento pede movimento para a direita e para cima', () => {
  const offset = offsetOf(person(1700, 0), 1920, 1080)
  assert.ok(offset.x > 0.4)
  assert.ok(offset.y > 0.3)
  assert.equal(planNudge(offset, START_PACE).axis, 'x')
  assert.equal(planNudge(offset, START_PACE).direction, 1)
  assert.deepEqual(planNudge({ x: 0, y: -0.4 }, START_PACE), { axis: 'y', direction: -1, ms: 480 })
})

test('pessoa enquadrada não mexe na câmera', () => {
  assert.equal(planNudge({ x: 0.1, y: -0.14 }, START_PACE), null)
})

test('nenhum toque passa do limite, por mais lenta que a câmera seja', () => {
  assert.equal(planNudge({ x: 0.5, y: 0 }, { x: 8000, y: 8000 }).ms, 1200)
})

test('aprende a velocidade da câmera e percebe quando ela não andou', () => {
  const nudge = { axis: 'x', direction: 1, ms: 500 }
  const faster = learnNudge(START_PACE, nudge, { x: 0.5, y: 0 })
  assert.equal(faster.result, 'moved')
  assert.equal(faster.pace.x, 1250)
  assert.equal(faster.pace.y, START_PACE.y)
  const stuck = learnNudge(START_PACE, nudge, { x: 0, y: 0 })
  assert.equal(stuck.result, 'stalled')
  assert.ok(stuck.pace.x > START_PACE.x)
})

test('percebe a câmera que vira para o lado contrário e refaz um toque que ainda dá para medir', () => {
  const nudge = { axis: 'x', direction: 1, ms: 250 }
  assert.equal(learnNudge(START_PACE, nudge, { x: -0.25, y: 0 }).result, 'wrongWay')
  assert.equal(redoNudge(nudge, START_PACE).ms, 500)
  assert.equal(redoNudge({ ...nudge, ms: 540 }, START_PACE).ms, 600)
})

test('mede para onde a câmera virou comparando duas imagens', () => {
  const texture = (x, y) => (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 255
  const view = (left, top) =>
    Float32Array.from({ length: SCENE_WIDTH * SCENE_HEIGHT }, (_, i) =>
      texture(left + (i % SCENE_WIDTH), top + Math.floor(i / SCENE_WIDTH)),
    )
  assert.deepEqual(cameraTravel(view(100, 100), view(116, 100)), { x: 0.25, y: 0 })
  assert.deepEqual(cameraTravel(view(100, 100), view(100, 91)), { x: 0, y: 0.25 })
  const blankWall = new Float32Array(SCENE_WIDTH * SCENE_HEIGHT).fill(300)
  assert.equal(cameraTravel(view(100, 100), blankWall), null)
})

test('continua com a mesma pessoa mesmo que outra maior apareça', () => {
  const small = person(100, 100, 50, 200)
  const large = person(1500, 100, 300, 900)
  assert.equal(pickPerson([small, large], null), large)
  assert.equal(pickPerson([small, large], person(120, 110, 50, 200)), small)
  assert.equal(pickPerson([], small), null)
})

test('converte a saída do modelo para a posição no quadro', () => {
  const output = new Float32Array((52 ** 2 + 26 ** 2 + 13 ** 2) * 85)
  const cell = (52 ** 2 + 26 * 10 + 20) * 85 // passo 16, coluna 20, linha 10
  output.set([0.5, 0.5, Math.log(2), Math.log(10), 0.9, 0.9], cell)
  const [found, ...others] = decodePeople(output, 0.5)
  assert.equal(others.length, 0)
  assert.deepEqual([found.x, found.y, found.width, found.height].map(Math.round), [624, 176, 64, 320])
})

test('certeza baixa, como a de um casaco na cadeira, não conta como pessoa', () => {
  const detect = (objectness, person) => {
    const output = new Float32Array((52 ** 2 + 26 ** 2 + 13 ** 2) * 85)
    output.set([0.5, 0.5, 1, 1, objectness, person], 0)
    return decodePeople(output, 1).length
  }
  assert.equal(detect(0.9, 0.8), 1)
  assert.equal(detect(0.75, 0.75), 0)
})

test('o modelo de pessoa incluído no app não vê ninguém em imagem lisa', async () => {
  ort.env.wasm.numThreads = 1
  const session = await ort.InferenceSession.create(fs.readFileSync(new URL('../public/models/yolox/yolox_tiny.onnx', import.meta.url)))
  const size = PERSON_INPUT_SIZE
  const input = new ort.Tensor('float32', new Float32Array(3 * size * size).fill(120), [1, 3, size, size])
  const results = await session.run({ [session.inputNames[0]]: input })
  assert.deepEqual(decodePeople(results[session.outputNames[0]].data, 1), [])
})

test('o toque sempre manda parar, mesmo quando o mover falha', async () => {
  const log = []
  const send = (action, run) => () => sendPtz('toque', action, run, run)
  await nudgePtz('toque', 5, send('move', async () => log.push('mover')), send('stop', async () => log.push('parar')))
  assert.deepEqual(log, ['mover', 'parar'])
  const refuse = async () => {
    throw new Error('NotAuthorized')
  }
  await assert.rejects(nudgePtz('toque', 5, send('move', refuse), send('stop', async () => log.push('parar'))), /NotAuthorized/)
  assert.deepEqual(log, ['mover', 'parar', 'parar'])
})

test('o toque não interrompe quem assumiu o controle no meio', async () => {
  const log = []
  const send = (action, label) => () => sendPtz('mao', action, async () => log.push(label), async () => undefined)
  const nudge = nudgePtz('mao', 30, send('move', 'app'), send('stop', 'parar do app'))
  await new Promise((r) => setTimeout(r, 10))
  await send('move', 'mão')()
  await nudge
  assert.deepEqual(log, ['app', 'mão'])
})

test('encerrar o toque manda parar na hora, antes de esquecer a câmera ou ir para uma posição', async () => {
  const log = []
  const send = (action, label) => () => sendPtz('fim', action, async () => log.push(label), async () => undefined)
  const started = Date.now()
  const nudge = nudgePtz('fim', 1500, send('move', 'mover'), send('stop', 'parar'))
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(hasNudges(), true)
  await endNudges('fim')
  await queuePtz('fim', async () => log.push('posição'))
  forgetPtz('fim')
  await nudge
  assert.deepEqual(log, ['mover', 'parar', 'posição'])
  assert.equal(hasNudges(), false)
  assert.ok(Date.now() - started < 1000)
})

test('câmera que não responde não segura o encerramento', async () => {
  const never = () => new Promise(() => {})
  nudgePtz('muda', 1500, never, never).catch(() => undefined)
  await new Promise((r) => setTimeout(r, 10))
  const started = Date.now()
  await endNudges()
  assert.ok(Date.now() - started < 3500)
  assert.equal(hasNudges(), false)
})

test('volta para a primeira posição salva quando a escolhida foi apagada', () => {
  const presets = [{ token: 'dvrip:21', name: 'Nova' }, { token: 'dvrip:22', name: 'Rua' }]
  assert.equal(homeOf('dvrip:22', presets), 'dvrip:22')
  assert.equal(homeOf('token-7', presets), 'dvrip:21')
  assert.equal(homeOf('token-7', []), '')
  assert.equal(homeOf('', presets), '')
})

test('guarda só o eixo confirmado, sem levar junto a inversão ainda em teste do outro', () => {
  const saved = new Map()
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) }
  setReversed('cam', 'y', true)
  saveReversed('cam', 'x', true)
  assert.deepEqual(getReversed('cam'), { x: true, y: true })
  assert.deepEqual(JSON.parse([...saved.values()][0]), { x: true, y: false })
  delete globalThis.localStorage
})

test('nota alguém entrando na cena, mesmo longe e aos poucos', () => {
  const empty = Float32Array.from({ length: SCENE_WIDTH * SCENE_HEIGHT }, (_, i) => 200 + ((i * 37) % 90))
  const withCells = (count, difference) => empty.map((value, i) => (i >= 500 && i < 500 + count ? value - difference : value))
  assert.equal(hasChanged(empty, empty), false)
  assert.equal(hasChanged(empty, withCells(3, 60)), true)
  assert.equal(hasChanged(empty, withCells(1, 60)), false) // relógio da imagem
  assert.equal(hasChanged(empty, withCells(400, 12)), false) // ruído
})

test('nuvem que escurece tudo por igual não chama a IA', () => {
  const day = Float32Array.from({ length: SCENE_WIDTH * SCENE_HEIGHT }, (_, i) => 300 + ((i * 37) % 90))
  assert.equal(hasChanged(day, day.map((value) => value - 80)), false)
})
