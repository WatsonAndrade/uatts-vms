import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import * as ort from 'onnxruntime-web/wasm'
import { loadSource } from './loadSource.mjs'

const { decodeFaces, isBetterFace, isSamePhoto, isWorthSaving, toModelInput } = await loadSource('../src/yunet.ts')
const SIZE = 64

function emptyOutputs() {
  const outputs = {}
  for (const stride of [8, 16, 32]) {
    const cells = (SIZE / stride) ** 2
    outputs[`cls_${stride}`] = new Float32Array(cells)
    outputs[`obj_${stride}`] = new Float32Array(cells)
    outputs[`bbox_${stride}`] = new Float32Array(cells * 4)
  }
  return outputs
}

function putFace(outputs, stride, cell, score, box) {
  outputs[`cls_${stride}`][cell] = score
  outputs[`obj_${stride}`][cell] = score
  outputs[`bbox_${stride}`].set(box, cell * 4)
}

test('converte a saída do modelo em posição e tamanho do rosto', () => {
  const outputs = emptyOutputs()
  putFace(outputs, 8, 8 * 2 + 3, 0.9, [0.5, 0.5, Math.log(2), Math.log(3)]) // linha 2, coluna 3
  const [face, ...others] = decodeFaces(outputs, SIZE)
  assert.equal(others.length, 0)
  assert.deepEqual([face.x, face.y, face.width, face.height].map(Math.round), [20, 8, 16, 24])
})

test('ignora rosto pouco provável e junta caixas repetidas do mesmo rosto', () => {
  const outputs = emptyOutputs()
  putFace(outputs, 16, 5, 0.95, [0.5, 0.5, 0.5, 0.5])
  putFace(outputs, 16, 6, 0.8, [-0.4, 0.5, 0.5, 0.5])
  putFace(outputs, 8, 63, 0.4, [0, 0, 0, 0])
  const faces = decodeFaces(outputs, SIZE)
  assert.equal(faces.length, 1)
  assert.ok(faces[0].score > 0.9)
})

test('entrega os pixels ao modelo em BGR, um canal por vez', () => {
  const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255])
  assert.deepEqual([...toModelInput(rgba)], [3, 6, 2, 5, 1, 4])
})

test('prefere o rosto maior; em tamanhos parecidos, o mais nítido', () => {
  const far = { faceHeight: 40, sharpness: 900 }
  const near = { faceHeight: 150, sharpness: 100 }
  const nearSharp = { faceHeight: 140, sharpness: 300 }
  assert.equal(isBetterFace(near, far), true)
  assert.equal(isBetterFace(far, near), false)
  assert.equal(isBetterFace(nearSharp, near), true)
  assert.equal(isBetterFace(near, nearSharp), false)
})

test('salva outra foto logo depois só se a pessoa chegou bem mais perto', () => {
  const saved = { at: 10_000, faceHeight: 60 }
  assert.equal(isWorthSaving({ faceHeight: 200, sharpness: 1 }, saved, 5_000), true)
  assert.equal(isWorthSaving({ faceHeight: 70, sharpness: 999 }, saved, 5_000), false)
  assert.equal(isWorthSaving({ faceHeight: 40, sharpness: 1 }, saved, 12_000), true) // foto antiga: vale qualquer rosto
})

test('rosto do mesmo instante da foto salva não vira outra foto', () => {
  const saved = { at: 10_050, takenAt: 10_000, faceHeight: 0 }
  assert.equal(isSamePhoto(10_000, saved), true)
  assert.equal(isSamePhoto(10_060, saved), true)
  assert.equal(isSamePhoto(12_000, saved), false)
})

test('o modelo incluído no app tem as saídas esperadas e não vê rosto em imagem lisa', async () => {
  ort.env.wasm.numThreads = 1
  const model = fs.readFileSync(new URL('../public/models/yunet/face_detection_yunet_2026may.onnx', import.meta.url))
  const session = await ort.InferenceSession.create(model)
  const input = toModelInput(new Uint8ClampedArray(SIZE * SIZE * 4).fill(120))
  const results = await session.run({ input: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
  const outputs = Object.fromEntries(Object.entries(results).map(([name, tensor]) => [name, tensor.data]))
  assert.deepEqual(decodeFaces(outputs, SIZE), [])
})
