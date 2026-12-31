import net from 'node:net'

export function frame(id, body) {
  const data = body === null ? Buffer.alloc(0) : Buffer.from(`${JSON.stringify(body)}\n\0`)
  const head = Buffer.alloc(20)
  head[0] = 0xff
  head.writeUInt32LE(7, 4)
  head.writeUInt16LE(id, 14)
  head.writeUInt32LE(data.length, 16)
  return Buffer.concat([head, data])
}

// Câmera mínima: responde login, configuração, inscrição e keepalive.
export async function fakeCamera(t, { login = { Ret: 100, SessionID: '0x7', ChannelNum: 1 }, motionEnabled = true, encrypted = false, port = 0, configs = {}, model = '' } = {}) {
  const camera = { logins: [], keepAlives: 0, ptz: [], writes: [], motionEnabled, socket: null }
  const server = net.createServer((socket) => {
    camera.socket = socket
    socket.on('error', () => undefined)
    let pending = Buffer.alloc(0)
    socket.on('data', (chunk) => {
      pending = Buffer.concat([pending, chunk])
      while (pending.length >= 20 && pending.length >= 20 + pending.readUInt32LE(16)) {
        const id = pending.readUInt16LE(14)
        const end = 20 + pending.readUInt32LE(16)
        const body = JSON.parse(pending.subarray(20, end - 2).toString())
        pending = pending.subarray(end)
        if (id === 1000) camera.logins.push(body)
        if (id === 1000) socket.write(frame(1001, login))
        if (id === 1042) {
          const value = body.Name === 'Detect.MotionDetect' ? [{ Enable: camera.motionEnabled }] : configs[body.Name]
          const config = value === undefined ? { Ret: 607 } : { Ret: 100, Name: body.Name, [body.Name]: value }
          socket.write(frame(1043, encrypted || camera.silentConfig ? null : config))
        }
        if (id === 1020) socket.write(frame(1021, { Ret: 100, SystemInfo: { HardWare: model } }))
        if (id === 1040) camera.writes.push(body)
        if (id === 1040) camera.motionEnabled = body[body.Name].Enable ?? camera.motionEnabled
        if (id === 1040) socket.write(frame(1041, { Ret: body.Name === 'Recusa' ? 102 : 100 }))
        if (id === 1360) socket.write(frame(1361, { Ret: 100, [body.Name]: { OtherFunction: { SupportDetectTrack: true } } }))
        if (id === 1500) socket.write(frame(1501, { Ret: 100 }))
        if (id === 1400) camera.ptz.push(body.OPPTZControl)
        if (id === 1400) socket.write(frame(1401, { Ret: 100 }))
        if (id === 1006) camera.keepAlives++
        if (id === 1006) socket.write(frame(1007, { Ret: 100 }))
      }
    })
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  t.after(() => {
    camera.socket?.destroy()
    server.close()
  })
  return Object.assign(camera, { port: server.address().port })
}
