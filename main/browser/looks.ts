import { readFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { looked, type LookCommand, type Looked } from '../../core/looks/edits'
import type { LookAt } from '../../shared/browser'
import { lookPanel, type LookPanel, type PanelHelp } from './lookPanel'
import { WORLD_ID } from './scripts'

let engine = ''
/**
 * One page or file that is being changed. Whether something is left to hand on is decided here alone, and the panel
 * and the app are both told. They would disagree if each worked it out.
 */
type Place = {
  at: LookAt
  panel: LookPanel
  ended?: () => void
  state?: Looked
  /** The page is gone, and only the changes are left. */
  over: boolean
  /** The changes that are in the conversation already. */
  told: string
}
const same = (a: LookAt, b: LookAt) => a.sid === b.sid && a.page === b.page && a.paper === b.paper
const written = (state: Looked | undefined) => (state?.edits.length ? JSON.stringify(state.edits) : '')
/** In a file the changes are in its text, which is asked about like any other. */
const pending = ({ at, state, told }: Place) =>
  at.page !== undefined && !!written(state) && written(state) !== told
const differences = z.array(z.object({ name: z.string().max(400), what: z.string().max(200) })).max(20000)
/** Changing how pages look. The part that works inside of them is put there while the person does it. */
export function lookers(win: Electron.BrowserWindow, help: Omit<PanelHelp, 'act' | 'attached'>) {
  const { events } = help
  const now = new Map<Electron.WebContents, Place>()
  /** Also those whose page is gone, as long as somebody may still hand on what was changed there. */
  const places = new Set<Place>()
  const run = (wc: Electron.WebContents, code: string) =>
    wc.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }]) as Promise<unknown>
  const placeAt = (at: LookAt) => [...places].find((x) => same(x.at, at))
  function drop(place: Place | undefined) {
    if (!place) return
    places.delete(place)
    place.panel.drop()
  }
  /** Both sides see the same. */
  function share(mine: Place, url?: string) {
    const { at, panel, state, over } = mine
    if (!state) return
    const left = pending(mine)
    panel.tell({ state: { ...state, images: undefined }, over, pending: left, ...(url && { url }) })
    // The app only has to know what became of the page.
    events('looks', { ...at, state: { ...state, picks: [] }, over, pending: left })
  }
  async function listen(wc: Electron.WebContents, mine: Place) {
    const on = () => now.get(wc) === mine && !wc.isDestroyed()
    try {
      while (on()) {
        // What comes out of a page is only believed as far as it has the right shape.
        const state = looked.safeParse(await run(wc, 'globalThis.__shikakiLooks?.now?.next()'))
        if (!on()) return
        if (!state.success) break
        mine.state = state.data
        share(mine, wc.getURL())
        if (state.data.key === 'scale') mine.panel.focus()
      }
    } catch (e) {
      if (!(e instanceof Error)) throw e
    }
    if (on()) end(wc)
  }
  function end(wc: Electron.WebContents, tell = true) {
    const found = now.get(wc)
    if (!found) return
    now.delete(wc)
    found.ended?.()
    if (!wc.isDestroyed()) void run(wc, 'globalThis.__shikakiLooks?.end()').catch(() => undefined)
    if (tell && found.state && pending(found)) {
      // Nothing of the page is there to be picked, compared or taken back.
      const rest = { picks: [], before: false, typing: false, undo: false, redo: false, key: undefined }
      found.state = { ...found.state, ...rest }
      found.over = true
      return share(found)
    }
    drop(found)
    if (tell) events('looks', found.at)
  }
  win.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) for (const x of places) drop(x)
  })
  win.on('closed', () => {
    for (const x of places) drop(x)
  })
  async function act(wc: Electron.WebContents, command: LookCommand) {
    if (now.has(wc)) await run(wc, `globalThis.__shikakiLooks?.now?.act(${JSON.stringify(command)})`)
  }
  return {
    /** `paper` is the name of the file it shows, where it shows one. */
    async begin(wc: Electron.WebContents, at: LookAt, ended?: () => void, paper?: string) {
      engine ||= readFileSync(path.join(__dirname, '../../looks.js'), 'utf8')
      drop(placeAt(at))
      const panel = lookPanel(win, wc, { ...at }, paper, {
        ...help,
        act: (command) => act(wc, command),
        attached() {
          mine.told = written(mine.state)
          if (!mine.over) return share(mine)
          // Its page is gone, and nothing is left to do with it.
          drop(mine)
          events('looks', mine.at)
        }
      })
      const mine: Place = { at: panel.at, panel, ended, over: false, told: '' }
      places.add(mine)
      now.set(wc, mine)
      wc.once('destroyed', () => {
        if (!places.has(mine)) return
        drop(mine)
        events('looks', mine.at)
      })
      try {
        await run(wc, engine)
        await run(wc, `globalThis.__shikakiLooks.begin(${at.paper !== undefined})`)
      } catch (e) {
        if (now.get(wc) === mine) now.delete(wc)
        drop(mine)
        throw e
      }
      if (now.get(wc) !== mine) return false
      void listen(wc, mine)
      return true
    },
    act,
    end,
    /** Also after the page is gone, while changes are left to hand on. */
    has: (at: LookAt) => !!placeAt(at),
    /** Everything that is changed there, with what was still being typed in the panel or in the page. */
    async settle(wc: Electron.WebContents) {
      const mine = now.get(wc)
      if (!mine) return
      await mine.panel.settle()
      if (now.get(wc) !== mine || wc.isDestroyed()) return
      const state = looked.safeParse(
        await run(wc, 'globalThis.__shikakiLooks?.now?.settle()').catch(() => undefined)
      )
      if (!state.success || now.get(wc) !== mine) return
      mine.state = state.data
      share(mine)
      return { ...state.data, picks: [] }
    },
    /** What of a file that was just written would not look the way its page does. Nothing where it cannot tell. */
    async check(wc: Electron.WebContents, copy: string, base: string) {
      if (!now.has(wc)) return
      const found = differences.safeParse(
        await run(
          wc,
          `globalThis.__shikakiLooks?.now?.check(${JSON.stringify(copy)}, ${JSON.stringify(base)})`
        ).catch(() => undefined)
      )
      return found.success ? found.data : undefined
    },
    /** Shows what lies over the page, hides it, or lets go of it for good. */
    place(at: LookAt, shown: boolean | null) {
      const place = placeAt(at)
      if (shown === null) drop(place)
      else place?.panel.show(shown)
    },
    pictures: async (at: LookAt) => (await placeAt(at)?.panel.pictures()) ?? []
  }
}
export type Lookers = ReturnType<typeof lookers>
