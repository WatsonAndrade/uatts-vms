import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSource } from './loadSource.mjs'

const { gridShape } = await loadSource('../src/gridShape.ts')

test('poucas câmeras ocupam a janela em vez de deixar espaço vazio', () => {
  assert.deepEqual(gridShape(1, 2), { columns: 1, rows: 1 })
  assert.deepEqual(gridShape(2, 2), { columns: 2, rows: 1 })
  assert.deepEqual(gridShape(4, 3), { columns: 2, rows: 2 })
})

test('com mais câmeras do que cabe, mantém a grade escolhida e rola', () => {
  assert.deepEqual(gridShape(7, 2), { columns: 2, rows: 2 })
  assert.deepEqual(gridShape(12, 3), { columns: 3, rows: 3 })
  assert.deepEqual(gridShape(3, 1), { columns: 1, rows: 1 })
})

test('sem câmera, ainda devolve uma grade válida', () => {
  assert.deepEqual(gridShape(0, 3), { columns: 1, rows: 1 })
})
