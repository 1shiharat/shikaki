import { readFileSync } from 'node:fs'
import path from 'node:path'
import { looked, type LookCommand } from '../../core/looks/edits'
import type { LookAt } from '../../shared/browser'
import type { Events } from '../../shared/model'
import { WORLD_ID } from './scripts'

let engine = ''
/** Changing how pages look. The part that works inside of them is put there while the person does it. */
export function lookers(events: Events) {
  const now = new Map<Electron.WebContents, { at: LookAt; ended?: () => void }>()
  const run = (wc: Electron.WebContents, code: string) =>
    wc.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }]) as Promise<unknown>
  async function listen(wc: Electron.WebContents, at: LookAt) {
    const on = () => now.get(wc)?.at === at && !wc.isDestroyed()
    try {
      while (on()) {
        // What comes out of a page is only believed as far as it has the right shape.
        const state = looked.safeParse(await run(wc, 'globalThis.__shikakiLooks?.now?.next()'))
        if (!on()) return
        if (!state.success) break
        events('looks', { ...at, state: state.data })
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
    if (tell) events('looks', found.at)
  }
  return {
    async begin(wc: Electron.WebContents, at: LookAt, ended?: () => void) {
      engine ||= readFileSync(path.join(__dirname, '../../looks.js'), 'utf8')
      const mine = { ...at }
      now.set(wc, { at: mine, ended })
      try {
        await run(wc, engine)
        await run(wc, `globalThis.__shikakiLooks.begin(${at.paper !== undefined})`)
      } catch (e) {
        if (now.get(wc)?.at === mine) now.delete(wc)
        throw e
      }
      if (now.get(wc)?.at !== mine) return false
      void listen(wc, mine)
      return true
    },
    async act(wc: Electron.WebContents, command: LookCommand) {
      if (now.has(wc)) await run(wc, `globalThis.__shikakiLooks?.now?.act(${JSON.stringify(command)})`)
    },
    end
  }
}
export type Lookers = ReturnType<typeof lookers>
