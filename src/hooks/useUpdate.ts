import { useEffect, useState } from 'react'
import { api } from '../services/api'
import type { UpdateState } from '../types'

/** null fora do app instalado, onde não há o que atualizar. */
export function useUpdate(): UpdateState | null {
  const [update, setUpdate] = useState<UpdateState | null>(null)

  useEffect(() => {
    const unsubscribe = api.onUpdateState(setUpdate)
    api.updateState().then(setUpdate, () => undefined)
    return unsubscribe
  }, [])

  return update
}
