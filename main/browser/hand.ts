import { answered, answering, world, type World } from './world'

const WORLD = 'shikaki'
/** The size of a page nobody has looked at yet. */
const SIZE = { width: 1280, height: 800 }
export const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(Error('Stopped'))
    const stop = () => {
      clearTimeout(timer)
      reject(Error('Stopped'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })

const keys: Record<string, [code: string, number: number, text?: string]> = {
  Enter: ['Enter', 13, '\r'],
  Tab: ['Tab', 9],
  Escape: ['Escape', 27],
  Backspace: ['Backspace', 8],
  Delete: ['Delete', 46],
  Space: ['Space', 32, ' '],
  ArrowLeft: ['ArrowLeft', 37],
  ArrowUp: ['ArrowUp', 38],
  ArrowRight: ['ArrowRight', 39],
  ArrowDown: ['ArrowDown', 40],
  PageUp: ['PageUp', 33],
  PageDown: ['PageDown', 34],
  End: ['End', 35],
  Home: ['Home', 36]
}
const modifiers = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }
/** Reads a key the way people write it, such as Shift+Tab. */
export function keyOf(words: string) {
  const parts = words.split('+').map((x) => x.trim())
  const name = parts.pop() ?? ''
  let held = 0
  for (const part of parts) {
    const found = Object.entries(modifiers).find(([key]) => key.toLowerCase() === part.toLowerCase())
    if (!found) return
    held |= found[1]
  }
  const special = Object.entries(keys).find(([key]) => key.toLowerCase() === name.toLowerCase())
  if (special) {
    const [key, [code, number, text]] = special
    return { key: key === 'Space' ? ' ' : key, code, number, text: held & 7 ? undefined : text, held }
  }
  if (!/^[a-z0-9]$/i.test(name)) return
  const upper = name.toUpperCase()
  return {
    key: held & 8 ? upper : name,
    code: /\d/.test(name) ? 'Digit' + name : 'Key' + upper,
    number: upper.charCodeAt(0),
    text: held & 7 ? undefined : held & 8 ? upper : name,
    held
  }
}

/** Acts in one page without taking the pointer, the keyboard or the focus of the person. */
export function hand(wc: Electron.WebContents) {
  /** Whether what the page hears now comes from here, and not from the person. */
  let driving = 0
  let chosen: number | undefined
  let sized = false
  const api = wc.debugger
  const send = async <T = Record<string, unknown>>(method: string, params: object = {}) =>
    (await api.sendCommand(method, params)) as T
  const heard = (_: unknown, method: string, params: { backendNodeId?: number }) => {
    if (method === 'Page.fileChooserOpened') chosen = params.backendNodeId
  }
  async function take() {
    if (wc.isDestroyed()) throw Error('The page is gone.')
    if (api.isAttached()) return
    api.attach('1.3')
    api.on('message', heard)
    await send('Page.enable')
    // Without it a page that nobody looks at gets neither clicks nor keys.
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })
    // The box of the system would wait for somebody who may not be there.
    await send('Page.setInterceptFileChooserDialog', { enabled: true })
  }
  function leave() {
    api.off('message', heard)
    sized = false
    chosen = undefined
    if (!wc.isDestroyed() && api.isAttached()) api.detach()
  }
  /** Gives a page a size of its own while it has none on the window. */
  async function size(on: { width: number; height: number } | boolean) {
    if (!on && !sized) return
    sized = !!on
    if (!on) return void (await send('Emulation.clearDeviceMetricsOverride'))
    const { width, height } = on === true ? SIZE : on
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 0, mobile: false })
  }
  async function run<T>(expression: string, own: boolean, byValue = true): Promise<T> {
    let contextId: number | undefined
    if (own) {
      const { frameTree } = await send<{ frameTree: { frame: { id: string } } }>('Page.getFrameTree')
      const made = await send<{ executionContextId: number }>('Page.createIsolatedWorld', {
        frameId: frameTree.frame.id,
        worldName: WORLD
      })
      contextId = made.executionContextId
    }
    const reply = await send<{
      result: { value?: T; objectId?: string }
      exceptionDetails?: { text: string; exception?: { description?: string } }
    }>('Runtime.evaluate', { expression, contextId, returnByValue: byValue, awaitPromise: true })
    if (reply.exceptionDetails)
      throw Error(
        reply.exceptionDetails.exception?.description?.split('\n')[0] ?? reply.exceptionDetails.text
      )
    return (byValue ? reply.result.value : reply.result.objectId) as T
  }
  /** Calls one of the functions that live beside the page. */
  async function ask<K extends keyof World>(name: K, ...args: Parameters<World[K]>) {
    const given = args.map((x) => (x === undefined ? 'undefined' : JSON.stringify(x))).join(',')
    const code = `(${world.toString()})();globalThis.__shikakiPage.${name}(${given})`
    return run<ReturnType<World[K]>>(code, true)
  }
  async function drive<T>(work: () => Promise<T>) {
    driving++
    try {
      return await work()
    } finally {
      driving--
    }
  }
  const mouse = (type: string, at: { x: number; y: number }, more: object = {}) =>
    drive(() => send('Input.dispatchMouseEvent', { type, ...at, ...more }))
  return {
    take,
    leave,
    size,
    ask,
    get driving() {
      return driving > 0
    },
    get sized() {
      return sized
    },
    /** The control for files the page has asked about since the last look. */
    async chooser() {
      const backendNodeId = chosen
      chosen = undefined
      if (!backendNodeId) return
      const { object } = await send<{ object: { objectId: string } }>('DOM.resolveNode', { backendNodeId })
      return object.objectId
    },
    async attach(at: number | string, files: string[]) {
      const code = `(${world.toString()})();globalThis.__shikakiPage.element(${at})`
      const objectId = typeof at === 'string' ? at : await run<string | undefined>(code, true, false)
      if (!objectId) throw Error('The control is gone. Read the page again.')
      await send('DOM.setFileInputFiles', { files, objectId })
    },
    async press(
      at: { x: number; y: number },
      how: 'click' | 'double' | 'right' | 'hover',
      signal: AbortSignal
    ) {
      await mouse('mouseMoved', at)
      if (how === 'hover') return
      await wait(60, signal)
      const button = how === 'right' ? 'right' : 'left'
      for (let clickCount = 1; clickCount <= (how === 'double' ? 2 : 1); clickCount++) {
        await mouse('mousePressed', at, { button, clickCount })
        await mouse('mouseReleased', at, { button, clickCount })
      }
    },
    /** Puts the words in at once, as if they were pasted. */
    write: (text: string) => drive(() => send('Input.insertText', { text })),
    key: (key: NonNullable<ReturnType<typeof keyOf>>) =>
      drive(async () => {
        const all = {
          key: key.key,
          code: key.code,
          windowsVirtualKeyCode: key.number,
          modifiers: key.held
        }
        await send('Input.dispatchKeyEvent', {
          type: key.text ? 'keyDown' : 'rawKeyDown',
          ...all,
          text: key.text
        })
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...all })
      }),
    answer: (agree: boolean, words?: string) =>
      run(`(${answering.toString()})(${agree},${JSON.stringify(words ?? null)})`, false),
    /** What the page said since then, and its own functions again. */
    answered: () => run<string[]>(`(${answered.toString()})()`, false).catch(() => [])
  }
}
export type Hand = ReturnType<typeof hand>
