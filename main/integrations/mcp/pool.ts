import { unkeyed } from '../../../core/agents/masks'
import type { ServerPlan } from '../../../core/agents/servers'
import { Trouble } from '../../../shared/integrations/problems'
import { session, patience, type Session } from './session'
import { Expired } from './wires'

/** What the ledger has under an id. The mark is another one after every change, also of a key. */
export type Found = { name: string; plan: ServerPlan; print: string; mark: string }

/** One open session for each server, shared by everything that reads from it, and closed when nobody does. */
export function pool(find: (id: string) => Found | undefined, { idle = 180000, limits = patience } = {}) {
  type Open = { mark: string; session: Session; uses: number; timer?: NodeJS.Timeout }
  const open = new Map<string, Open>()
  const closing = new Set<Promise<void>>()
  let over = false
  function close(id: string, item = open.get(id)) {
    if (!item) return
    clearTimeout(item.timer)
    if (open.get(id) === item) open.delete(id)
    const end = item.session.close().finally(() => closing.delete(end))
    closing.add(end)
  }
  function take(id: string, mark: string, plan: ServerPlan) {
    const known = open.get(id)
    if (known && known.mark === mark && !known.session.over()) return known
    if (known) close(id, known)
    const item: Open = { mark, session: session(plan, limits), uses: 0 }
    open.set(id, item)
    return item
  }
  async function use<T>(id: string, work: (session: Session) => Promise<T>, again = true): Promise<T> {
    const found = find(id)
    if (!found) throw new Trouble('serverGone')
    if (over) throw new Trouble('serverStopped')
    const item = take(id, found.mark, found.plan)
    clearTimeout(item.timer)
    item.uses++
    try {
      await item.session.ready
      return await work(item.session)
    } catch (error) {
      if (error instanceof Trouble) throw new Trouble(error.problem, unkeyed(found.plan, error.detail))
      if (!(error instanceof Expired)) throw error
      close(id, item)
      if (!again) throw new Trouble('network')
    } finally {
      item.uses--
      if (item.session.over()) close(id, item)
      else if (!item.uses && open.get(id) === item) {
        item.timer = setTimeout(() => close(id, item), idle)
        item.timer.unref()
      }
    }
    return use(id, work, false)
  }
  return {
    use,
    /** Ends what the ledger no longer has in this form. */
    sweep() {
      for (const [id, item] of open) if (find(id)?.mark !== item.mark) close(id, item)
    },
    async stop() {
      over = true
      for (const id of [...open.keys()]) close(id)
      await Promise.all(closing)
    }
  }
}
