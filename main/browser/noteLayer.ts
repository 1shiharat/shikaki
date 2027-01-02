import { WebContentsView } from 'electron'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { noteReplies, type NoteCommand, type NoteReply } from '../../core/notes/commands'
import type { Size } from '../../core/notes/shape'
import type { NoteNews } from '../../shared/notes'
import type { ViewState } from './pages'
import { WORLD_ID } from './scripts'

let engine = ''
/** How long a page may take to answer, and how long once it has missed that. */
const patience = 3000
const impatience = 300
const html = path.join(__dirname, '../../notes.html')

/**
 * A clear view above a page. Everything one types and presses happens there, because a page can read and change
 * text that has the cursor even in a closed part of its own document. What sticks to the page is drawn inside of
 * it, in a world of its own.
 */
export function noteLayer(win: Electron.BrowserWindow, entry: ViewState) {
  const page = entry.wc
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      focusOnNavigation: false,
      preload: path.join(__dirname, '../../preload/notes.js')
    }
  })
  const { webContents: wc } = view
  view.setBackgroundColor('#00000000')
  view.setVisible(false)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e) => e.preventDefault())
  win.contentView.addChildView(view)
  const loaded = wc.loadFile(html)
  const waiting = new Set<(why: Error) => void>()
  const lost = () => waiting.forEach((no) => no(Error('Gone')))
  page.on('render-process-gone', lost)
  page.on('destroyed', lost)
  /** What changes the page happens one after the other, so that a picture shows what was meant. */
  let turn: Promise<unknown> = Promise.resolve()
  let silent = false

  /** A page that is gone or hangs never answers, and that must not stop what comes after it. */
  function run(code: string, most?: number) {
    return new Promise<unknown>((ok, no) => {
      if (page.isDestroyed() || page.isCrashed()) return no(Error('Gone'))
      const timer = most && setTimeout(() => ((silent = true), end(no)(Error('Late'))), most)
      const end =
        <T>(then: (value: T) => void) =>
        (value: T) => {
          if (timer) clearTimeout(timer)
          waiting.delete(no)
          then(value)
        }
      waiting.add(no)
      page.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }]).then((value) => {
        silent = false
        end(ok)(value)
      }, end(no))
    })
  }
  async function ask<K extends NoteCommand['do']>(command: Extract<NoteCommand, { do: K }>) {
    const code = `globalThis.__shikakiNotes?.now?.act(${JSON.stringify(command)})`
    const reply = noteReplies[command.do as K].safeParse(await run(code, silent ? impatience : patience))
    if (!reply.success) throw Error('Page')
    return reply.data as NoteReply<K>
  }
  return {
    entry,
    view,
    wc,
    loaded,
    ask,
    /** Goes on also after something has failed. */
    line<T>(work: () => Promise<T>) {
      const next = turn.then(work, work)
      turn = next.catch(() => undefined)
      return next
    },
    async enter() {
      engine ||= readFileSync(path.join(__dirname, '../../notesInside.js'), 'utf8')
      await run(engine + ';globalThis.__shikakiNotes.begin()')
    },
    /** Done once the page shows nothing of it any more. */
    async leave() {
      await run('globalThis.__shikakiNotes?.end()', 1000).catch(() => undefined)
    },
    tell(news: NoteNews) {
      if (!wc.isDestroyed()) wc.send('notes', news)
    },
    /** Exactly above its page, and above everything that came later. */
    place(shown: boolean) {
      if (win.isDestroyed() || wc.isDestroyed()) return
      const bounds = entry.view.getBounds()
      view.setBounds(bounds)
      view.setBorderRadius(entry.screen ? 8 : 0)
      view.setVisible(shown && bounds.width > 0)
      win.contentView.addChildView(view)
    },
    /** From the window of the layer to that of the page, whatever size either believes to have. */
    spot({ x, y, from }: { x: number; y: number; from: Size }) {
      const { width, height } = entry.view.getBounds()
      return { x: Math.round((x * width) / from.width), y: Math.round((y * height) / from.height) }
    },
    remove() {
      page.off('render-process-gone', lost)
      page.off('destroyed', lost)
      if (!win.isDestroyed()) win.contentView.removeChildView(view)
      if (!wc.isDestroyed()) wc.close({ waitForBeforeUnload: false })
    }
  }
}
export type NoteLayer = ReturnType<typeof noteLayer>
