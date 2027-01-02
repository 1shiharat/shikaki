import { standIn } from './agents/standIn'
import { copyright } from '../shared/identity'
import { Updates } from './updates/controller'
import { keyFor } from './updates/feed'
import { channel } from '../shared/updates'
type WorkerReply =
  | { closed: true }
  | {
      keyring: import('node:worker_threads').MessagePort
      flag: SharedArrayBuffer
      value: string
      encrypt: boolean
    }
  | { token: number; native: 'authorize'; value: string }
  | { token: number; native: 'front'; value: null }
  | { token: number; native: 'trash'; value: string }
  | { token: number; native: 'reveal'; value: string }
  | { token: number; native: 'open'; value: Electron.OpenDialogOptions }
  | { token: number; native: 'save'; value: Electron.SaveDialogOptions }
  | { token: number; native: 'page'; value: import('../shared/browser').PageWork }
  | { stop: number }
  /** In how many conversations an answer is being written. */
  | { working: number }
  | { event: string; value: unknown }
  | { id: number; value: unknown; error?: string }
import { validate, type Action } from '../shared/ipc'
import { inputs, type Payload } from '../shared/ipc'
import { app, BrowserWindow, ipcMain, dialog, protocol, session } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Worker, SHARE_ENV } from 'node:worker_threads'
import { nativeTheme, powerMonitor, shell, safeStorage } from 'electron'
import { library } from './browser/library'
import { loginBook } from './browser/logins'
import { vault } from './browser/vault'
import { opened } from './system/opened'
import { presence } from './system/presence'
import { dragOut } from './files/dragOut'
import { outward } from './files/outward'
import { lookers } from './browser/looks'
import { pages } from './browser/pages'
import { paperScheme } from '../core/looks/between'
import { papers } from './files/papers'
import { shelf } from './browser/shelf'
app.commandLine.appendSwitch('disable-background-networking')
protocol.registerSchemesAsPrivileged([{ scheme: paperScheme, privileges: { standard: true, secure: true } }])
const html = path.join(__dirname, '../index.html')
const data = process.env.SHIKAKI_HOME
if (data && path.isAbsolute(data)) {
  app.setPath('userData', data)
  app.setPath('logs', path.join(data, 'logs'))
  app.setPath('crashDumps', path.join(data, 'crashes'))
}
// Before the app is ready, because the system hands over the link that started it right then.
const links = opened(app)
// Leaving while the app still starts makes the unfinished steps fail. That is not a storage problem.
let leaving = false
app.on('before-quit', () => {
  leaving = true
})
if (!app.requestSingleInstanceLock()) app.quit()
else
  app
    .whenReady()
    .then(start)
    .catch(() => {
      if (!leaving) dialog.showErrorBox('Shikaki', 'Unable to open workspace storage.')
      app.quit()
    })
/** Whether the system keeps a key for this app. Linux without a key store would only pretend to. */
const keyed = () =>
  safeStorage.isEncryptionAvailable() &&
  !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')
async function start() {
  const file = path.join(app.getPath('userData'), 'studio.db')
  await fs.promises.mkdir(path.dirname(file), { recursive: true })
  if (leaving) return
  app.setAboutPanelOptions({
    applicationName: app.getName(),
    applicationVersion: app.getVersion(),
    copyright
  })
  if (process.platform === 'win32') app.setAppUserModelId('org.shikaki.studio')
  const win = new BrowserWindow({
    autoHideMenuBar: process.platform === 'win32',
    // The first row of the window doubles as the title bar.
    ...(process.platform === 'darwin' && {
      titleBarStyle: 'hiddenInset' as const,
      trafficLightPosition: { x: 14, y: 10 }
    }),
    width: 1320,
    height: 860,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#edf3f0',
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: path.join(__dirname, '../preload/preload.js')
    }
  })
  if (process.platform === 'win32') {
    // The frame counts as part of the window there, and the page needs the smallest size for itself.
    const [outer, inner] = [win.getSize(), win.getContentSize()]
    win.setMinimumSize(900 + outer[0] - inner[0], 620 + outer[1] - inner[1])
  }
  // A white title bar above a dark page is what happens otherwise. Pages in the browser pane follow as well.
  if (process.platform === 'win32')
    win.webContents.on('did-change-theme-color', (_, color) => {
      nativeTheme.themeSource = !color ? 'system' : color === '#000000' ? 'dark' : 'light'
    })
  const events = (kind: string, value?: unknown) => {
    if (!win.isDestroyed()) win.webContents.send('event', kind, value)
  }
  win.webContents.on('before-input-event', (event, input) => {
    if ((input.meta || input.control) && input.key.toLowerCase() === 'r') {
      event.preventDefault()
      if (input.type === 'keyDown' && !input.isAutoRepeat) events('reload')
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false))
  const home = app.getPath('userData')
  const safe = process.argv.includes('--safe-mode')
  const updates = new Updates({
    home,
    current: app.getVersion(),
    packaged: app.isPackaged,
    bundled: path.join(__dirname, '../channel.json'),
    safe,
    send: (state) => events('update', state),
    select: async () => {
      const { filePaths, canceled } = await dialog.showOpenDialog(win, {
        properties: ['openFile'],
        filters: [{ name: 'Shikaki', extensions: ['json'] }]
      })
      if (canceled || !filePaths.length) return
      if ((await fs.promises.stat(filePaths[0])).size > 8192) throw Error('Config')
      const source = channel.parse(JSON.parse(await fs.promises.readFile(filePaths[0], 'utf8')))
      const confirmed = await dialog.showMessageBox(win, {
        type: 'warning',
        message: 'Shikaki · ' + new URL(source.url).origin,
        detail: 'Ed25519 · SHA-256\n' + keyFor(source).fingerprint,
        buttons: ['Cancel', 'Trust publisher / 配布元を信頼'],
        cancelId: 0,
        defaultId: 0
      })
      if (confirmed.response === 1) return source
    },
    open: (url) => shell.openExternal(url),
    reveal: (file) => shell.showItemInFolder(file),
    close: () => {
      outside.end()
      win.close()
    }
  })
  win.webContents.on('will-prevent-unload', () => {
    void updates.cancelled().catch(() => events('storageError'))
  })
  const shown = new Set<import('electron').Notification>()
  const books = library(path.join(home, 'browser.db'))
  const locked = vault(path.join(home, 'logins'), {
    ready: keyed,
    lock: (text) => safeStorage.encryptString(text),
    unlock: (data) => safeStorage.decryptString(data)
  })
  const looks = lookers(win, {
    events,
    files: (sid, q) =>
      ask('lookup', validate('lookup', { sid, q, ends: ['.png', '.jpg', '.jpeg', '.webp', '.gif'] })),
    image: (sid, file) => ask('image', validate('image', { sid, file }))
  })
  const browser = pages({
    looks,
    books,
    vault: locked,
    win,
    events,
    home,
    launch: (url) => shell.openExternal(url),
    reveal: (file) => shell.showItemInFolder(file),
    start: (file) => shell.openPath(file)
  })
  win.on('closed', () => books.close())
  const passwords = loginBook(win, locked, browser.recount)
  const outside = presence(win, {
    events,
    ask: (action, body, pictures) => reach({ quick: { action, body, pictures } })
  })
  links.listen(() => {
    events('openedLink')
    if (win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
  const inFolder = async (sid: number, file: string) =>
    String(await ask('fullPath', validate('fullPath', { sid, file })))
  const paper = papers({ win, looks, inFolder, events })
  const desktop = {
    ...outside.actions,
    ...links.actions,
    ...browser.actions,
    ...paper.actions,
    ...outward(win, inFolder),
    look: [
      inputs.look,
      async ({ sid, page, paper: id, command }: Payload<'look'>) => {
        const wc = id === undefined ? browser.wcOf({ sid, page: page ?? 0 }) : paper.look(id)
        if (wc) await looks.act(wc, command)
      }
    ] as const,
    placeLooks: [
      inputs.placeLooks,
      ({ shown, ...at }: Payload<'placeLooks'>) => looks.place(at, shown)
    ] as const,
    freezeLooks: [inputs.freezeLooks, (at: Payload<'freezeLooks'>) => looks.pictures(at)] as const,
    settleLooks: [
      inputs.settleLooks,
      ({ paper: id }: Payload<'settleLooks'>) => {
        const wc = id === undefined ? undefined : paper.look(id)
        return wc && looks.settle(wc)
      }
    ] as const,
    checkLooks: [
      inputs.checkLooks,
      ({ paper: id, copy, base }: Payload<'checkLooks'>) => {
        const wc = id === undefined ? undefined : paper.look(id)
        return wc && looks.check(wc, copy, base)
      }
    ] as const,
    ...shelf(win, books, events, { vault: locked, read: passwords.read, changed: browser.recount }),
    ...passwords.actions,
    reloadView: [inputs.reloadView, () => win.reload()] as const,
    link: [inputs.link, (p: Payload<'link'>) => require('electron').shell.openExternal(p.url)] as const,
    copy: [inputs.copy, (p: Payload<'copy'>) => require('electron').clipboard.writeText(p.code)] as const,
    notify: [
      inputs.notify,
      (p: Payload<'notify'>) => {
        const { Notification } = require('electron')
        if (!Notification.isSupported()) return
        const notice = new Notification({ title: p.title, body: p.message })
        // Without this the notice is collected, and choosing it does nothing.
        shown.add(notice)
        notice.on('close', () => shown.delete(notice))
        notice.on('click', () => {
          shown.delete(notice)
          if (win.isDestroyed()) return
          if (win.isMinimized()) win.restore()
          win.show()
          win.focus()
          events('openTalk', p.sid)
        })
        notice.show()
      }
    ] as const,
    dragOut: dragOut(win, {
      inFolder,
      downloads: browser.actions.downloads[1]
    }),
    update: [inputs.update, (p: Payload<'update'>) => updates.handle(p)] as const
  }
  type All = typeof desktop & import('./backend').Backend
  const checked: All extends import('../shared/ipc').Handlers ? true : never = true
  if (!checked) throw Error('Handlers')
  const worker = new Worker(require.resolve('./backend.js'), {
    env: SHARE_ENV,
    workerData: { file, safe: process.argv.includes('--safe-mode'), resources: process.resourcesPath }
  })
  let health = process.argv.find((arg) => /^--update-health=[0-9a-f-]{36}$/.test(arg))?.split('=')[1]
  let seq = 0,
    dead = '',
    quitting = false
  const calls = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  const reach = (message: { action: Action; value: unknown } | { quick: unknown }) =>
    new Promise<unknown>((resolve, reject) => {
      if (dead || quitting) return reject(Error(dead || 'Closed'))
      const id = ++seq
      calls.set(id, { resolve, reject })
      worker.postMessage({ id, ...message })
    })
  const ask = (action: Action, value: unknown) => reach({ action, value })
  /** What agents do in pages right now, so that it can be ended. */
  const steps = new Map<number, AbortController>()
  const fail = (e: Error) => {
    dead = e.message
    outside.busy(0)
    for (const c of calls.values()) c.reject(e)
    calls.clear()
    events('refresh')
  }
  worker.on('error', fail)
  worker.on('exit', () => {
    if (!quitting && !dead) fail(Error('Backend'))
  })
  // A slow or crashed backend must not cancel an update the user has already confirmed.
  let settled = false
  const leave = async () => {
    settled = true
    try {
      await updates.afterClose()
    } catch {
      dialog.showErrorBox('Shikaki', 'Update could not start. Reopen the current version.')
    }
    app.quit()
  }
  worker.on('message', async (m: WorkerReply) => {
    if ('closed' in m) {
      await worker.terminate()
      await leave()
      return
    }
    if ('keyring' in m) {
      const flag = new Int32Array(m.flag)
      try {
        if (!keyed()) throw Error()
        m.keyring.postMessage(
          m.encrypt
            ? safeStorage.encryptString(m.value).toString('base64')
            : safeStorage.decryptString(Buffer.from(m.value, 'base64'))
        )
      } catch {
        m.keyring.postMessage(null)
      } finally {
        Atomics.store(flag, 0, 1)
        Atomics.notify(flag, 0)
        m.keyring.close()
      }
      return
    }
    if ('working' in m) return outside.busy(m.working)
    if ('stop' in m) return void steps.get(m.stop)?.abort()
    if ('native' in m && m.native === 'page') {
      const stop = new AbortController()
      steps.set(m.token, stop)
      try {
        worker.postMessage({ response: m.token, value: await browser.agent(m.value, stop.signal) })
      } catch (e) {
        worker.postMessage({ response: m.token, error: e instanceof Error ? e.message : String(e) })
      } finally {
        steps.delete(m.token)
      }
      return
    }
    if ('native' in m && m.native === 'front') {
      // The browser lies above now, and a window alone does not bring its app forward on macOS.
      outside.front()
      app.focus({ steal: true })
      worker.postMessage({ response: m.token })
      return
    }
    if ('native' in m) {
      try {
        if (m.native === 'authorize' && new URL(m.value).protocol !== 'https:') throw Error('HTTPS')
        const value =
          m.native === 'authorize'
            ? await shell.openExternal(m.value)
            : m.native === 'trash'
              ? await shell.trashItem(m.value)
              : m.native === 'reveal'
                ? shell.showItemInFolder(m.value)
                : m.native === 'open'
                  ? await dialog.showOpenDialog(win, m.value)
                  : await dialog.showSaveDialog(win, m.value)
        worker.postMessage({ response: m.token, value })
      } catch (e) {
        worker.postMessage({ response: m.token, error: String(e) })
      }
      return
    }
    if ('event' in m) {
      events(m.event, m.value)
      return
    }
    const pending = calls.get(m.id)
    calls.delete(m.id)
    if (m.error) pending?.reject(Error(m.error))
    else pending?.resolve(m.value)
  })
  // Nobody means to go on talking to a computer that is locked or asleep.
  for (const event of ['lock-screen', 'suspend'] as const)
    powerMonitor.on(event as 'suspend', () => worker.postMessage({ locked: true }))
  powerMonitor.on('resume', () => {
    worker.postMessage({ wake: true })
    updates.tick()
  })
  ipcMain.handle('request', async (event, key, value) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      event.senderFrame.url !== pathToFileURL(html).href ||
      typeof key !== 'string' ||
      !Object.hasOwn(inputs, key)
    )
      throw Error('IPC')
    const action = key as Action
    const parsed = validate(action, value)
    if (Object.hasOwn(desktop, action)) {
      const fn = desktop[action as keyof typeof desktop][1] as (p: Payload<Action>) => unknown
      if (action === 'update' && (parsed as Payload<'update'>).action === 'status' && health) {
        const token = health
        health = undefined
        await fs.promises.writeFile(path.join(home, 'update-' + token), 'OK', { flag: 'wx' })
      }
      return fn(parsed)
    }
    return ask(action, parsed)
  })

  win.on('closed', () => {
    quitting = true
    updates.stop()
    if (dead) return void leave()
    worker.postMessage({ shutdown: true })
    setTimeout(() => void leave(), 6000).unref()
  })
  // Quitting closes the window first and would then end at once, leaving behind what agents started.
  app.on('will-quit', (e) => {
    if (!settled && quitting && !dead) e.preventDefault()
  })
  app.on('window-all-closed', () => {})
  win.on('close', (e) => {
    if (!e.defaultPrevented) leaving = true
  })
  await win.loadFile(html)
  if (win.isDestroyed()) return
  // The windows of tests must not take the keyboard from whoever works beside them.
  if (standIn && !app.isPackaged) win.showInactive()
  else win.show()
  updates.start()
}
