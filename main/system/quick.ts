import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow, clipboard, ipcMain, screen, shell } from 'electron'
import type { z } from 'zod'
import { phoneInputs } from '../../shared/phone'
import { pictures, quickInputs, type QuickAction } from '../../shared/presence'
import { allowGrab, grab } from './grab'

const low = { width: 620, height: 176 }
const high = { width: 620, height: 600 }
const rest = 5 * 60000
/**
 * A small window over every other program. It has a way of its own to the app, on which nothing passes but
 * what a paired phone may ask as well, and the few things listed in `quickInputs`.
 */
export function quickWindow(deps: {
  ask: (action: string, body: unknown, pictures: string[]) => Promise<unknown>
  /** Shows the main window, with this conversation if there is one. */
  open: (sid?: number) => void
}) {
  const file = path.join(__dirname, '../../quick.html')
  let win: BrowserWindow | undefined
  let timer: NodeJS.Timeout | undefined
  const alive = () => (win && !win.isDestroyed() ? win : undefined)
  function hide() {
    const at = alive()
    if (!at?.isVisible()) return
    at.hide()
    clearTimeout(timer)
    timer = setTimeout(() => alive()?.destroy(), rest)
    timer.unref?.()
  }
  function place(to: BrowserWindow, size: typeof low) {
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const height = Math.min(size.height, workArea.height - 40)
    to.setBounds({
      width: size.width,
      height,
      x: Math.round(workArea.x + (workArea.width - size.width) / 2),
      y: Math.round(workArea.y + Math.min(workArea.height * 0.2, (workArea.height - height) / 2))
    })
  }
  async function show() {
    clearTimeout(timer)
    const old = alive()
    if (old) {
      if (!old.isVisible()) {
        const [, height] = old.getSize()
        place(old, height > low.height + 40 ? high : low)
      }
      old.show()
      old.webContents.send('quick', 'shown')
      return
    }
    const next = (win = new BrowserWindow({
      ...low,
      show: false,
      frame: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: 'Shikaki',
      // On a Mac a panel takes the keys without bringing the whole app to the front.
      ...(process.platform === 'darwin' && { type: 'panel' }),
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        preload: path.join(__dirname, '../../preload/quick.js')
      }
    }))
    if (process.platform === 'darwin')
      next.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    next.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    next.webContents.on('will-navigate', (e) => e.preventDefault())
    next.on('close', (e) => {
      if (!next.isVisible()) return
      e.preventDefault()
      hide()
    })
    next.on('blur', () => {
      if (!next.isDestroyed()) next.webContents.send('quick', 'left')
    })
    place(next, low)
    await next.loadFile(file)
    if (!next.isDestroyed()) next.show()
  }
  type Body<K extends QuickAction> = z.output<(typeof quickInputs)[K]>
  const own: { [K in QuickAction]: (body: Body<K>) => unknown } = {
    hide,
    open: ({ sid }) => {
      hide()
      deps.open(sid)
    },
    grab: async () => {
      const at = alive()
      at?.hide()
      try {
        return await grab()
      } finally {
        if (alive()) at?.show()
      }
    },
    allowGrab: () => allowGrab(),
    copy: ({ code }) => clipboard.writeText(code),
    link: ({ url }) => shell.openExternal(url),
    grow: ({ on }) => {
      const at = alive()
      if (at) place(at, on ? high : low)
    }
  }
  ipcMain.handle('quick', (event, action: unknown, body: unknown, images: unknown) => {
    const at = alive()
    if (
      !at ||
      event.sender !== at.webContents ||
      event.senderFrame !== at.webContents.mainFrame ||
      event.senderFrame.url !== pathToFileURL(file).href ||
      typeof action !== 'string'
    )
      throw Error('IPC')
    if (Object.hasOwn(quickInputs, action)) {
      const name = action as QuickAction
      return (own[name] as (body: unknown) => unknown)(quickInputs[name].parse(body))
    }
    if (!Object.hasOwn(phoneInputs, action)) throw Error('IPC')
    return deps.ask(action, body, pictures.parse(images ?? []))
  })
  return {
    show,
    hide,
    toggle: () => (alive()?.isVisible() ? hide() : show()),
    end: () => {
      clearTimeout(timer)
      alive()?.destroy()
    }
  }
}
