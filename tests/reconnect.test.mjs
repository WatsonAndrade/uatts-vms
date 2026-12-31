import assert from 'node:assert/strict'
import test from 'node:test'
import reconnect from '../dist-electron/reconnect.js'

const { connectWithRecovery } = reconnect
const OLD = '192.0.2.10'
const NEW = '192.0.2.20'
const SERIAL = '0123456789abcdef'

const refused = () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })

function fakeCamera(hostOnline, error = refused) {
  const tried = []
  const connect = async (host) => {
    tried.push(host)
    if (host !== hostOnline) throw error()
    return { host }
  }
  return { connect, tried }
}

test('usa o IP salvo quando a busca não encontra a câmera', async () => {
  const { connect, tried } = fakeCamera(OLD)
  const locate = async () => null
  assert.deepEqual(await connectWithRecovery({ host: OLD, serial: SERIAL }, connect, locate), { host: OLD })
  assert.deepEqual(tried, [OLD])
})

test('segue a câmera para o IP novo pelo número de série', async () => {
  const { connect, tried } = fakeCamera(NEW)
  const locate = async (serial) => (serial === SERIAL ? NEW : null)
  assert.deepEqual(await connectWithRecovery({ host: OLD, serial: SERIAL }, connect, locate), { host: NEW })
  assert.deepEqual(tried, [NEW])
})

test('não abre outra câmera que herdou o IP antigo e aceita a mesma senha', async () => {
  const tried = []
  const connect = async (host) => {
    tried.push(host)
    return { host }
  }
  assert.deepEqual(await connectWithRecovery({ host: OLD, serial: SERIAL }, connect, async () => NEW), { host: NEW })
  assert.deepEqual(tried, [NEW])
})

test('sem número de série não procura nem envia a senha a outro aparelho', async () => {
  const { connect, tried } = fakeCamera(NEW)
  const locate = () => assert.fail('não deveria procurar')
  await assert.rejects(connectWithRecovery({ host: OLD }, connect, locate), /não encontrada em 192\.0\.2\.10/)
  assert.deepEqual(tried, [OLD])
})

test('senha recusada no mesmo IP não gera segunda tentativa', async () => {
  const { connect, tried } = fakeCamera(null, () => new Error('ONVIF SOAP Fault: Sender not Authorized'))
  const pending = connectWithRecovery({ host: OLD, serial: SERIAL }, connect, async () => OLD)
  await assert.rejects(pending, /Usuário ou senha recusados/)
  assert.deepEqual(tried, [OLD])
})

test('senha recusada no IP novo informa a senha, não o IP antigo', async () => {
  const connect = async (host) => {
    throw host === OLD ? refused() : new Error('ONVIF SOAP Fault: Sender not Authorized')
  }
  const pending = connectWithRecovery({ host: OLD, serial: SERIAL }, connect, async () => NEW)
  await assert.rejects(pending, /Usuário ou senha recusados/)
})

test('erro desconhecido mantém a mensagem original', async () => {
  const { connect } = fakeCamera(null, () => new Error('Wrong ONVIF SOAP response'))
  await assert.rejects(connectWithRecovery({ host: OLD }, connect, async () => null), /Wrong ONVIF SOAP response/)
})
