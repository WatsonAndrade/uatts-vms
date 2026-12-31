import { useEffect, useState } from 'react'
import { api } from '../services/api'
import type { HistoryState } from '../types'

const EMPTY: HistoryState = { segments: [], hasAudio: false }

// O histórico sobrevive à troca de stream: o que houve antes da queda é o que importa.
export function useHistory(cameraId: string, profileToken: string, isLive: boolean): HistoryState {
  const [history, setHistory] = useState(EMPTY)

  useEffect(() => {
    const stopListening = api.onHistory((id, state) => id === cameraId && setHistory(state))
    return () => {
      stopListening()
      void api.forgetHistory(cameraId)
    }
  }, [cameraId])

  useEffect(() => {
    if (!isLive) return
    void api.recordHistory(cameraId, profileToken)
    return () => void api.pauseHistory(cameraId)
  }, [cameraId, profileToken, isLive])

  return history
}
