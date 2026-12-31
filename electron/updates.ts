import type { AppUpdater } from 'electron-updater'

export interface UpdateState {
  current: string
  /** Versão nova encontrada; vazio = nenhuma. */
  version: string
  status: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'installing'
  percent: number
  error: string
}

interface Updates {
  state: () => UpdateState
  check: () => Promise<void>
  install: () => Promise<void>
}

type Updater = Pick<AppUpdater, 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall' | 'on'>

export function createUpdates(updater: Updater, current: string, onChange: (state: UpdateState) => void): Updates {
  let state: UpdateState = { current, version: '', status: 'idle', percent: 0, error: '' }

  const change = (patch: Partial<UpdateState>) => {
    state = { ...state, ...patch }
    onChange(state)
  }

  updater.on('download-progress', ({ percent }) => change({ percent: Math.round(percent) }))
  // As falhas de busca e download já chegam pelas promessas; a do instalador, só por aqui.
  updater.on('error', () => {
    if (state.status === 'installing') change({ status: 'available', error: 'Não consegui instalar a atualização.' })
  })

  const check = async () => {
    if (['checking', 'downloading', 'installing'].includes(state.status)) return
    change({ status: 'checking', error: '' })
    try {
      const result = await updater.checkForUpdates()
      if (result?.isUpdateAvailable) change({ status: 'available', version: result.updateInfo.version })
      else change({ status: 'latest', version: '' })
    } catch {
      change({ status: state.version ? 'available' : 'idle', error: 'Não consegui procurar atualizações. Confira a internet.' })
    }
  }

  const install = async () => {
    if (state.status !== 'available') return
    change({ status: 'downloading', percent: 0, error: '' })
    try {
      await updater.downloadUpdate()
    } catch {
      change({ status: 'available', error: 'Não consegui baixar a atualização. Tente de novo.' })
      return
    }
    change({ status: 'installing' })
    updater.quitAndInstall(true, true)
  }

  return { state: () => state, check, install }
}
