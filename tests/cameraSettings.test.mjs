import assert from 'node:assert/strict'
import test from 'node:test'
import cameraSettings from '../dist-electron/cameraSettings.js'

const { readSettings, changeSetting } = cameraSettings
const PARAM = 'Camera.Param.[0]'
const MOTION = 'Detect.MotionDetect.[0]'
const HUMAN = 'Detect.HumanDetection.[0]'
const TRACK = 'Detect.DetectTrack'

function fakeConfig({ abilities = {}, onWrite, ...overrides } = {}) {
  const stored = {
    [PARAM]: { DayNightColor: '0x00000000', PictureFlip: '0x00000000', PictureMirror: '0x00000001', Night_nfLevel: 3, Extra: [1] },
    [MOTION]: { Enable: true, Level: 3, Region: ['0xffffffff'] },
    [HUMAN]: { Enable: true },
    [TRACK]: { Enable: 0, Sensitivity: 1, ReturnTime: 45 },
    ...overrides,
  }
  const writes = []
  return {
    stored,
    writes,
    ability: async () => ({ OtherFunction: abilities }),
    read: async (name) => stored[name] ?? null,
    write: async (name, value) => {
      writes.push([name, value])
      stored[name] = value
      onWrite?.(stored, name, value)
    },
  }
}

const find = (settings, key) => settings.find((s) => s.key === key)

test('lê os valores da câmera, seja qual for o formato', async () => {
  const settings = await readSettings(fakeConfig({ abilities: { SupportDetectTrack: true } }))
  assert.equal(find(settings, 'mirror').value, '1')
  assert.equal(find(settings, 'motionDetect').value, '1')
  assert.equal(find(settings, 'nightNoise').value, '3')
  assert.equal(find(settings, 'track').value, '0')
})

test('esconde o que a câmera não tem', async () => {
  const settings = await readSettings(fakeConfig({ [HUMAN]: null }))
  assert.equal(find(settings, 'humanDetect'), undefined)
  assert.equal(find(settings, 'backlight'), undefined)
  assert.equal(find(settings, 'track'), undefined)
})

test('só oferece os modos de luz branca a quem tem luz branca', async () => {
  const plain = await readSettings(fakeConfig())
  assert.deepEqual(find(plain, 'dayNight').options, ['0', '1', '2'])
  const white = await readSettings(fakeConfig({ abilities: { SupportCameraWhiteLight: true } }))
  assert.deepEqual(find(white, 'dayNight').options, ['0', '1', '2', '3', '4', '5'])
})

test('inclui o valor atual mesmo fora da lista', async () => {
  const settings = await readSettings(fakeConfig({ abilities: { SupportDetectTrack: true } }))
  assert.deepEqual(find(settings, 'trackReturn').options, ['10', '30', '45', '60', '300'])
})

test('muda só o campo pedido e mantém o formato original', async () => {
  const config = fakeConfig({ abilities: { SupportDetectTrack: true } })
  await changeSetting(config, 'dayNight', '2')
  await changeSetting(config, 'motionDetect', '0')
  await changeSetting(config, 'track', '1')
  assert.deepEqual(config.writes[0], [
    PARAM,
    { DayNightColor: '0x00000002', PictureFlip: '0x00000000', PictureMirror: '0x00000001', Night_nfLevel: 3, Extra: [1] },
  ])
  assert.deepEqual(config.writes[1], [MOTION, { Enable: false, Level: 3, Region: ['0xffffffff'] }])
  assert.deepEqual(config.writes[2], [TRACK, { Enable: 1, Sensitivity: 1, ReturnTime: 45 }])
})

test('devolve o que a câmera mudou por conta própria', async () => {
  const config = fakeConfig({
    abilities: { SupportDetectTrack: true },
    onWrite: (stored, name) => name === TRACK && (stored[HUMAN] = { Enable: false }),
  })
  assert.equal(find(await changeSetting(config, 'track', '1'), 'humanDetect').value, '0')
})

test('bitrate, exposição e nitidez mudam só o próprio campo dentro do bloco', async () => {
  const ENCODE = 'Simplify.Encode'
  const COLOR = 'AVEnc.VideoColor.[0]'
  const encode = [{ MainFormat: { Video: { BitRate: 2500, FPS: 25 } }, ExtraFormat: { Video: { BitRate: 500 } } }, { MainFormat: 'outro canal' }]
  const config = fakeConfig({
    [ENCODE]: encode,
    [COLOR]: [{ Enable: 1, VideoColorParam: { Acutance: 0x0f08, Contrast: 50 } }, { Enable: 0 }],
    [PARAM]: { ExposureParam: { LeastTime: '0x00000100', MostTime: '0x00010000' } },
  })
  const settings = await readSettings(config)
  assert.equal(find(settings, 'bitrate').value, '2500')
  assert.ok(find(settings, 'bitrate').options.includes('2500'))
  assert.equal(find(settings, 'sharpness').value, '8')
  assert.equal(find(settings, 'exposure').value, '65536')

  await changeSetting(config, 'bitrate', '4096')
  await changeSetting(config, 'sharpness', '12')
  await changeSetting(config, 'exposure', '16667')
  assert.deepEqual(config.stored[ENCODE], [
    { MainFormat: { Video: { BitRate: 4096, FPS: 25 } }, ExtraFormat: { Video: { BitRate: 500 } } },
    { MainFormat: 'outro canal' },
  ])
  assert.deepEqual(config.stored[COLOR], [{ Enable: 1, VideoColorParam: { Acutance: 0x0f0c, Contrast: 50 } }, { Enable: 0 }])
  assert.deepEqual(config.stored[PARAM].ExposureParam, { LeastTime: '0x00000100', MostTime: '0x0000411B' })
  assert.equal(encode[0].MainFormat.Video.BitRate, 2500)
  await assert.rejects(changeSetting(config, 'bitrate', '99999'), /inválido/)
})

test('avisa quando a câmera diz que aceitou mas não mudou', async () => {
  const config = fakeConfig({ onWrite: (stored) => (stored[PARAM] = { ...stored[PARAM], DayNightColor: '0x00000000' }) })
  await assert.rejects(changeSetting(config, 'dayNight', '1'), /manteve o valor anterior/)
})

test('recusa ajuste ou valor desconhecido sem escrever na câmera', async () => {
  const config = fakeConfig()
  await assert.rejects(changeSetting(config, 'senha', '1'), /inválido/)
  await assert.rejects(changeSetting(config, '__proto__', '1'), /inválido/)
  await assert.rejects(changeSetting(config, 'dayNight', '4'), /inválido/)
  await assert.rejects(changeSetting(config, 'track', '1'), /inválido/)
  assert.equal(config.writes.length, 0)
})

test('duas mudanças seguidas não se desfazem', async () => {
  const config = fakeConfig()
  const slow = { ...config, read: async (name) => {
    const value = config.stored[name]
    await new Promise((r) => setTimeout(r, 10))
    return value ?? null
  } }
  await Promise.all([changeSetting(slow, 'flip', '1'), changeSetting(slow, 'mirror', '0')])
  assert.equal(config.stored[PARAM].PictureFlip, '0x00000001')
  assert.equal(config.stored[PARAM].PictureMirror, '0x00000000')
})
