import { type BrowserWindow, Menu, Tray, app, nativeImage } from 'electron'
import path from 'node:path'

const ICON_PX = 32

// Sem esta referência o ícone some quando a memória é limpa.
let tray: Tray | null = null

export function showWindow(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

/** Fechar a janela só a esconde: as câmeras continuam gravando e o app sai pelo menu do ícone. */
export function keepInTray(win: BrowserWindow, isQuitting: () => boolean): void {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'))
  const created = new Tray(icon.resize({ width: ICON_PX, quality: 'best' }))
  created.setToolTip('Uatts VMS')
  created.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir', click: () => showWindow(win) },
      { type: 'separator' },
      { label: 'Sair', click: () => app.quit() },
    ]),
  )
  created.on('click', () => showWindow(win))
  tray = created

  // O som de uma câmera não pode continuar sem uma janela para desligá-lo.
  win.on('hide', () => win.webContents.setAudioMuted(true))
  win.on('show', () => win.webContents.setAudioMuted(false))

  let hasExplained = false
  win.on('close', (event) => {
    if (isQuitting()) return
    event.preventDefault()
    win.hide()
    if (hasExplained) return
    hasExplained = true
    tray?.displayBalloon({
      iconType: 'info',
      title: 'O Uatts VMS continua aberto',
      content: 'As câmeras seguem gravando. Para sair, clique com o botão direito no ícone ao lado do relógio.',
    })
  })
}
