const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { EventEmitter } = require('node:events') as typeof import('node:events')
const Module = require('node:module') as typeof import('node:module') & {
  _load: (name: string, ...rest: unknown[]) => unknown
}
const { menuOf } = require('../dist/main/system/menu.js') as typeof import('../main/system/menu')
const { presence, systemKey, systemWords } =
  require('../dist/shared/presence.js') as typeof import('../shared/presence')
type Item = Electron.MenuItemConstructorOptions

const words = Object.fromEntries(systemWords.map((x) => [x, x])) as import('../shared/presence').SystemWords
const wish = { words, keys: { files: 'e', settings: ',' }, tray: false, awake: false, quick: '' }
const flat = (list: Item[]): Item[] =>
  list.flatMap((x) => [x, ...(Array.isArray(x.submenu) ? flat(x.submenu) : [])])

/** The part of the system this talks to, written down instead of done. */
function system() {
  const seen = { awake: new Set<number>(), held: new Set<string>(), trays: 0, menus: 0 }
  let ever = 0
  class Tray {
    constructor() {
      seen.trays++
    }
    setToolTip() {}
    setContextMenu() {}
    on() {}
    destroy() {
      seen.trays--
    }
  }
  const app = Object.assign(new EventEmitter(), { getName: () => 'Shikaki', quit() {} })
  const electron = {
    app,
    Tray,
    Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => seen.menus++ },
    nativeImage: { createEmpty: () => ({ addRepresentation() {}, setTemplateImage() {} }) },
    globalShortcut: {
      register: (key: string) => key !== 'Alt+F1' && !!seen.held.add(key),
      unregister: (key: string) => seen.held.delete(key),
      unregisterAll: () => seen.held.clear()
    },
    powerSaveBlocker: {
      start: () => (seen.awake.add(++ever), ever),
      stop: (id: number) => assert.ok(seen.awake.delete(id))
    },
    ipcMain: { handle() {} }
  }
  const load = Module._load
  Module._load = (name, ...rest) => (name === 'electron' ? electron : load(name, ...rest))
  const file = require.resolve('../dist/main/system/presence.js')
  for (const x of Object.keys(require.cache)) if (/dist.main.system/.test(x)) delete require.cache[x]
  const made = (require(file) as typeof import('../main/system/presence')).presence
  Module._load = load
  const win = Object.assign(new EventEmitter(), {
    webContents: new EventEmitter(),
    hidden: false,
    isDestroyed: () => false,
    isMinimized: () => false,
    isFullScreen: () => false,
    show() {
      win.hidden = false
    },
    hide() {
      win.hidden = true
    },
    focus() {}
  })
  const part = made(win as unknown as Electron.BrowserWindow, { events() {}, ask: async () => undefined })
  const close = () => {
    let stayed = false
    win.emit('close', { preventDefault: () => (stayed = true) })
    return stayed
  }
  return { seen, app, win, part, close, set: (x: object) => part.actions.present[1]({ ...wish, ...x }) }
}

test('the computer sleeps again however the work ends', () => {
  const { seen, part, set, win } = system()
  part.busy(1)
  assert.equal(seen.awake.size, 0, 'nobody asked for it')
  set({ awake: true })
  assert.equal(seen.awake.size, 1)
  part.busy(3)
  assert.equal(seen.awake.size, 1, 'once is enough')
  // The same call tells that the part doing the work broke down.
  part.busy(0)
  assert.equal(seen.awake.size, 0)
  part.busy(1)
  set({ awake: false })
  assert.equal(seen.awake.size, 0, 'turned off in the middle')
  set({ awake: true })
  assert.equal(seen.awake.size, 1)
  win.emit('closed')
  assert.equal(seen.awake.size, 0)
})
test('closing only puts the window away while there is another way back', () => {
  const { seen, app, win, part, close, set } = system()
  assert.equal(close(), false)
  set({ tray: true })
  assert.equal(seen.trays, 1)
  assert.equal(close(), true)
  assert.ok(win.hidden)
  // Quitting asks about unsaved work. Who stays has the window again, and closing means the same as before.
  app.emit('before-quit')
  assert.equal(close(), false)
  win.webContents.emit('will-prevent-unload')
  assert.equal(win.hidden, false)
  assert.equal(close(), true)
  part.end()
  assert.equal(close(), false, 'an update leaves')
  set({ tray: false })
  assert.equal(seen.trays, 0)
})
test('the key for the whole computer is held only as long as it is wanted', () => {
  const { seen, set, app } = system()
  assert.deepEqual(set({}), { quick: 'off' })
  assert.deepEqual(set({ quick: 'Alt+Shift+J' }), { quick: 'on' })
  assert.deepEqual(set({ quick: 'Alt+F1' }), { quick: 'taken' })
  assert.equal(seen.held.size, 0, 'the old one is given back')
  set({ quick: 'Alt+K' })
  assert.deepEqual([...seen.held], ['Alt+K'])
  assert.deepEqual(set({ quick: '' }), { quick: 'off' })
  assert.equal(seen.held.size, 0)
  set({ quick: 'Alt+K' })
  app.emit('will-quit')
  assert.equal(seen.held.size, 0)
})
test('keys that would take a letter from everybody are refused', () => {
  for (const key of ['', 'Alt+J', 'CommandOrControl+Shift+Space', 'Control+Alt+1', 'Shift+F5', 'Super+,'])
    assert.ok(systemKey.safeParse(key).success, key)
  for (const key of ['J', 'Shift+J', 'F5', 'Space', 'Alt+', 'Alt+Delete', 'Alt+J+K'])
    assert.ok(!systemKey.safeParse(key).success, key)
  assert.ok(!presence.safeParse({ ...wish, more: 1 }).success)
})
test('the menu has everything for editing, and takes keys only where the window hears them first', () => {
  const pressed: string[] = []
  const make = (mac: boolean) =>
    flat(menuOf(wish, (x) => pressed.push(x), { mac, name: 'Shikaki', quick: 'Alt+J' }))
  for (const mac of [true, false]) {
    const all = make(mac)
    for (const role of ['undo', 'redo', 'cut', 'copy', 'paste', 'pasteAndMatchStyle', 'selectAll', 'quit'])
      assert.equal(all.filter((x) => x.role === role).length, 1, role)
    const files = all.find((x) => x.id === 'files')!
    assert.equal(files.accelerator, 'CommandOrControl+E')
    assert.equal(files.registerAccelerator, mac)
    assert.equal(all.find((x) => x.id === 'terminal')!.accelerator, undefined)
    assert.equal(all.find((x) => x.id === 'quick')!.registerAccelerator, false)
    assert.equal(all.filter((x) => x.id === 'settings').length, 1)
    ;(files.click as () => void)()
  }
  assert.deepEqual(pressed, ['files', 'files'])
  assert.ok(make(true).some((x) => x.role === 'services'))
  assert.ok(!make(false).some((x) => x.role === 'services'))
})
