import { useEffect, useRef, useState } from 'react'
import { api } from '../services/api'

const ICE_GATHER_TIMEOUT_MS = 2000
const RETRY_DELAYS_MS = [1000, 3000, 8000, 15_000, 30_000]
const STALL_CHECK_MS = 2000
const STALL_LIMIT_MS = 10_000

function waitIceGathering(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve()
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check)
      resolve()
    }
    const check = () => pc.iceGatheringState === 'complete' && done()
    pc.addEventListener('icegatheringstatechange', check)
    setTimeout(done, ICE_GATHER_TIMEOUT_MS)
  })
}

async function videoBytesReceived(pc: RTCPeerConnection): Promise<number> {
  for (const report of (await pc.getStats()).values()) {
    if (report.type === 'inbound-rtp' && report.kind === 'video') return report.bytesReceived ?? 0
  }
  return 0
}

// Insistir com a senha errada pode bloquear o usuário na câmera: só o usuário resolve.
const needsPassword = (error: Error) => /senha/i.test(error.message)

// `renewSession` refaz o login (e acha o IP novo) a cada tentativa; mudar `loginCount` reabre o vídeo na hora.
export function useLiveStream(
  cameraId: string,
  profileToken: string,
  loginCount: number,
  renewSession: () => Promise<void>,
) {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [status, setStatus] = useState('')
  const renewRef = useRef(renewSession)
  renewRef.current = renewSession

  useEffect(() => {
    let cancelled = false
    let attempt = 0
    let connection: RTCPeerConnection | null = null
    let retryTimer: ReturnType<typeof setTimeout>
    let stallTimer: ReturnType<typeof setInterval>

    const close = () => {
      clearInterval(stallTimer)
      connection?.close()
      connection = null
      setStream(null)
    }

    const retryLater = (reason: string) => {
      close()
      setStatus(`${reason}. Reconectando…`)
      const delay = RETRY_DELAYS_MS[Math.min(attempt++, RETRY_DELAYS_MS.length - 1)]
      retryTimer = setTimeout(() => {
        renewRef
          .current()
          .then(() => (cancelled ? undefined : open()))
          .catch(handleFailure)
      }, delay)
    }

    const handleFailure = (error: Error) => {
      if (cancelled) return
      if (!needsPassword(error)) return retryLater(error.message)
      close()
      setStatus(error.message)
    }

    // A conexão com o go2rtc pode seguir aberta com a câmera morta: o que vale é chegar vídeo.
    const watchStall = (pc: RTCPeerConnection) => {
      let lastBytes = 0
      let lastProgress = Date.now()
      stallTimer = setInterval(async () => {
        const bytes = await videoBytesReceived(pc)
        if (connection !== pc) return
        if (bytes > lastBytes) {
          lastBytes = bytes
          lastProgress = Date.now()
          attempt = 0
        } else if (Date.now() - lastProgress > STALL_LIMIT_MS) {
          retryLater('Vídeo interrompido')
        }
      }, STALL_CHECK_MS)
    }

    const open = async () => {
      const pc = new RTCPeerConnection()
      connection = pc
      pc.addTransceiver('video', { direction: 'recvonly' })
      pc.addTransceiver('audio', { direction: 'recvonly' })
      pc.ontrack = (event) => {
        setStream(event.streams[0])
        setStatus('')
      }
      pc.onconnectionstatechange = () => {
        if (connection === pc && pc.connectionState === 'failed') retryLater('Conexão perdida')
      }
      await pc.setLocalDescription(await pc.createOffer())
      await waitIceGathering(pc)
      const answer = await api.webrtc(cameraId, profileToken, pc.localDescription?.sdp ?? '')
      if (connection !== pc) return
      await pc.setRemoteDescription({ type: 'answer', sdp: answer })
      watchStall(pc)
    }

    setStatus('Conectando ao vídeo…')
    open().catch(handleFailure)

    return () => {
      cancelled = true
      clearTimeout(retryTimer)
      close()
    }
  }, [cameraId, profileToken, loginCount])

  return { stream, status }
}
