import { app, globalShortcut, Menu, nativeImage, powerSaveBlocker, Tray, type BrowserWindow } from 'electron'
import { inputs, type Payload } from '../../shared/ipc'
import type { Presence, PresenceReply } from '../../shared/presence'
import { grab, allowGrab } from './grab'
import { markElsewhere, markOnMac } from './mark'
import { menuOf, trayMenu } from './menu'
import { quickWindow } from './quick'

const mac = process.platform === 'darwin'
/** How the app shows itself outside of its window: menu, mark next to the clock, small window, staying awake. */
export function presence(
  win: BrowserWindow,
  deps: {
    events: (kind: string, value?: unknown) => void
    ask: Parameters<typeof quickWindow>[0]['ask']
  }
) {
  let known: Presence | undefined
  let tray: Tray | undefined
  let working = 0
  let awake: number | undefined
  let key = ''
  /** The window may only disappear when there is another way back to it. */
  let ending = false
  function front() {
    if (win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  const quick = quickWindow({
    ask: deps.ask,
    open: (sid) => {
      front()
      if (sid) deps.events('openTalk', sid)
    }
  })
  const act = (id: string) => {
    if (id === 'quit') return app.quit()
    if (id === 'quick') return void quick.toggle()
    if (win.isDestroyed()) return
    if (id === 'closeWindow') return win.close()
    front()
    if (id !== 'openApp') deps.events('menu', id)
  }
  function draw() {
    if (!known) return
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(menuOf(known, act, { mac, name: app.getName(), quick: key }))
    )
    if (!known.tray) {
      tray?.destroy()
      tray = undefined
      return
    }
    if (!tray) {
      const image = nativeImage.createEmpty()
      image.addRepresentation({ scaleFactor: 2, dataURL: mac ? markOnMac : markElsewhere })
      if (mac) image.setTemplateImage(true)
      tray = new Tray(image)
      tray.setToolTip(app.getName())
      // On a Mac a press opens the menu. Elsewhere it opens the window, and the menu has the other button.
      if (!mac) tray.on('click', front)
    }
    tray.setContextMenu(Menu.buildFromTemplate(trayMenu(known.words, act, app.getName(), working)))
  }
  function stay() {
    const wanted = !!known?.awake && working > 0
    if (wanted === (awake !== undefined)) return
    if (wanted) awake = powerSaveBlocker.start('prevent-app-suspension')
    else {
      powerSaveBlocker.stop(awake!)
      awake = undefined
    }
  }
  /** Asks for the key of the whole computer. Whoever has it already keeps it. */
  function bind(next: string): PresenceReply {
    if (next !== key) {
      if (key) globalShortcut.unregister(key)
      key = next && globalShortcut.register(next, () => void quick.toggle()) ? next : ''
    }
    return { quick: !next ? 'off' : key ? 'on' : 'taken' }
  }
  win.on('close', (e) => {
    if (ending || !tray) return
    e.preventDefault()
    // A full screen of its own would stay behind empty.
    if (win.isFullScreen()) {
      win.once('leave-full-screen', () => win.hide())
      win.setFullScreen(false)
    } else win.hide()
  })
  win.webContents.on('will-prevent-unload', () => {
    // The window asks what to do with unsaved work, so it has to be seen, and it stays.
    ending = false
    front()
  })
  app.on('before-quit', () => (ending = true))
  app.on('activate', front)
  app.on('second-instance', front)
  app.on('will-quit', () => globalShortcut.unregisterAll())
  win.on('closed', () => {
    quick.end()
    tray?.destroy()
    tray = undefined
    working = 0
    stay()
  })
  return {
    front,
    /** From here on closing means leaving, for example for an update. */
    end: () => {
      ending = true
    },
    busy: (n: number) => {
      if (n === working) return
      working = n
      stay()
      draw()
    },
    actions: {
      present: [
        inputs.present,
        (p: Payload<'present'>) => {
          known = p
          const reply = bind(p.quick)
          stay()
          draw()
          return reply
        }
      ] as const,
      grabScreen: [
        inputs.grabScreen,
        async () => {
          // What one wants to show is usually behind this window.
          win.hide()
          try {
            return await grab()
          } finally {
            front()
          }
        }
      ] as const,
      allowGrab: [inputs.allowGrab, () => allowGrab()] as const,
      quick: [inputs.quick, () => quick.show()] as const
    }
  }
}
