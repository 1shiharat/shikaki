import { createHash } from 'node:crypto'
import { z } from 'zod'
import { unkeyed } from '../../../core/agents/masks'
import { markOf, shapeText, type ServerTool } from '../../../core/agents/tools'
import {
  detailKey,
  held,
  nothing,
  refusal,
  refusing,
  rowsOf,
  sameness,
  sample,
  type Fields,
  type Sample
} from '../../../core/inbox/reading'
import { askedOf, fill, type Args, type Clock } from '../../../core/inbox/slots'
import { channel, type Letter } from '../../../shared/integrations/catalog'
import {
  feed as feedForm,
  toolAccount,
  type Feed,
  type Reader,
  type ToolAccount
} from '../../../shared/integrations/mcp'
import { problems, Trouble, type Problem } from '../../../shared/integrations/problems'
import type { Store } from '../../context'
import type { Found, pool } from './pool'
import type { Session } from './session'

export const hash = (text: string) => createHash('sha256').update(text).digest('hex')
export const shapeOf = (tool: ServerTool) => hash(shapeText(tool.inputSchema))
/** As many as the inbox keeps of one connection. */
const keeps = 500
const details = { round: 20, beside: 2, alone: 3, tries: 3, most: 12 }
/** One item alone may be to blame for these. They end the session, so whoever was asked beside it fails too. */
const ending: Problem[] = ['large', 'slow', 'serverStopped']
const single: Problem[] = [...ending, 'toolFailed', 'unreadable']
/** These last until the person does something. Everything else may pass by itself. */
const lasting: Problem[] = [
  'serverGone',
  'serverChanged',
  'toolGone',
  'toolChanged',
  'toolWrites',
  'needsKey',
  'needsLogin',
  'rules'
]
const draft = z.object({
  id: z.string(),
  sender: z.string(),
  subject: z.string(),
  body: z.string(),
  at: z.number().optional(),
  link: z.string()
})
/** An item whose details are still to be asked for, with what to ask. */
const queued = draft.extend({
  args: z.record(z.string(), z.unknown()),
  /** How often its details did not come. */
  tries: z.number().default(0)
})
type Queued = z.output<typeof queued>
type Ready = z.output<typeof draft>
const state = z
  .object({
    /** When the last round that went well began. */
    last: z.number().optional(),
    tried: z.number().default(0),
    trouble: z.enum(problems).optional(),
    detail: z.string().default(''),
    /** What was taken once is known by a short mark, also after the inbox let it go. */
    seen: z.string().array().default([]),
    waiting: queued.array().default([]),
    /** What an AI read in which words, so that the same words are not read again. */
    read: z.object({ of: z.string(), found: draft.array() }).optional()
  })
  .default({ tried: 0, detail: '', seen: [], waiting: [] })
type State = z.output<typeof state>
const markOfId = (id: string) => hash(id).slice(0, 16)

/** The same check for a first look, for connecting and for every round. Nothing is called around it. */
export function allowedTool(list: ServerTool[], name: string, agreed?: { shape: string; marked: boolean }) {
  const tool = list.find((x) => x.name === name)
  if (!tool) throw new Trouble('toolGone')
  const mark = markOf(tool)
  if (mark === 'writes') throw new Trouble('toolWrites')
  if (agreed && (agreed.shape !== shapeOf(tool) || (agreed.marked && mark !== 'reads')))
    throw new Trouble('toolChanged')
  return tool
}
const filled = (args: Args, clock: Clock, tool: ServerTool, item?: unknown) =>
  fill(args, clock, tool.inputSchema, item)

export type Extract = (reader: Reader, words: string) => Promise<Sample[]>
/** Without an answer the AI is what has to be looked after, and not the server. */
export const readBy = (extract: Extract, reader: Reader, words: string) =>
  extract(reader, words).catch((error: unknown) => {
    if (error instanceof Trouble) throw error
    throw new Trouble('readerSilent', error instanceof Error ? error.message : String(error))
  })
type Plan = Pick<Feed, 'tool' | 'detail' | 'fields' | 'reader'>
export type Item = Omit<Sample, 'key'> & { id: string; row: unknown }
const itemOf = (row: unknown, { fields, detail }: Pick<Plan, 'fields' | 'detail'>): Item => {
  const { key, ...rest } = sample(row, fields)
  // Without a number of its own the first words an item came with are its name for good.
  const words = sameness({ key, ...rest })
  const told = rest.sender || rest.subject || rest.body
  const name = detail ? words + JSON.stringify(askedOf(detail.args, row)) : told ? words : JSON.stringify(row)
  return { ...rest, id: key || '~' + hash(name).slice(0, 32), row }
}
const once = <T extends { id: string }>(list: T[]) => [...new Map(list.map((x) => [x.id, x])).values()]

/** Asks for the list and reads its items. Used by the first look as well as by every round. */
export async function listed(
  session: Session,
  tool: ServerTool,
  plan: Plan,
  clock: Clock,
  read: (reader: Reader, words: string) => Promise<Item[]>
) {
  const reply = await session.call(tool.name, filled(plan.tool.args, clock, tool))
  const { value, words } = held(reply)
  const rows = value === undefined ? undefined : rowsOf(value, plan.fields.list)
  if (rows) {
    const items = once(rows.map((row) => itemOf(row, plan)))
    // Without a list of its own the answer is the one item, so an error in it would pass for a letter.
    const empty = !items.length || (!plan.fields.list.length && !items.some((x) => x.subject || x.body))
    const wrong = empty && refusal(value)
    if (typeof wrong === 'string') throw new Trouble('toolFailed', wrong)
    return { value, words, items }
  }
  if (value === undefined && nothing(words)) return { value, words, items: [] }
  if (plan.reader && words) {
    const items = once(await read(plan.reader, words))
    if (!items.length && refusing(words)) throw new Trouble('toolFailed', words)
    return { value, words, items }
  }
  throw new Trouble('unreadable')
}
/** What the second tool says about one item. Its number stays the one it has in the list. */
export async function detailed(session: Session, name: string, args: Args, fields: Fields) {
  const { value, words } = held(await session.call(name, args))
  const row = { [detailKey]: value ?? words }
  const { sender, subject, body, at, link } = sample(row, fields)
  return { sender, subject, body, at, link }
}
/** Later words only fill what they really have. */
export const merged = <T extends object>(item: T, more: object): T => ({
  ...item,
  ...Object.fromEntries(Object.entries(more).filter(([, x]) => x !== '' && x !== undefined))
})
async function beside<T>(list: T[], most: number, work: (item: T) => Promise<void>) {
  const left = [...list]
  const line = async () => {
    for (let item = left.shift(); item !== undefined; item = left.shift()) await work(item)
  }
  await Promise.all(Array.from({ length: most }, line))
}

type Ledger = (id: string) => Found | undefined
export function feeds(
  s: Store,
  ledger: Ledger,
  servers: Pick<ReturnType<typeof pool>, 'use'>,
  { may, extract }: { may: (name: string) => boolean; extract?: Extract }
) {
  const all = () => s.load('feeds', toolAccount.array().default([]))
  const save = (list: ToolAccount[]) => s.set('feeds', list)
  const letters = (id: string) => s.load('letters:' + id, channel.array().default([]))
  const stateKey = (id: string) => 'inbox:' + id + ':feed'
  const stateOf = (id: string): State => s.load(stateKey(id), state)
  /** What a round found out, until the inbox has written down its letters. */
  const unsettled = new Map<string, State>()
  const account = (id: string) => {
    const found = all().find((x) => x.id === id)
    if (!found) throw Error('Disconnected')
    return found
  }
  /** The server as it was agreed to, or the reason why it is left alone. */
  function agreed({ server, print }: Pick<Feed, 'server' | 'print'>) {
    const found = ledger(server)
    if (!found) throw new Trouble('serverGone')
    if (!may(found.name)) throw new Trouble('rules')
    if (found.print !== print) throw new Trouble('serverChanged')
    return found
  }
  /** Asks for some of those that wait. One that does not come holds up no other, and is tried a few times more. */
  async function asked({ server, detail, fields }: Feed, tool: ServerTool, waiting: Queued[]) {
    const now = waiting.slice(0, details.round)
    const ready: Ready[] = []
    const done = new Set<string>()
    const failed = new Map<string, Trouble>()
    const again: Queued[] = []
    let stopped: Trouble | undefined
    const known = new WeakSet<Session>()
    const ask = ({ args, tries: _, ...item }: Queued) =>
      servers.use(server, async (session) => {
        // One that ended was started anew, and may offer something else by now.
        if (!known.has(session)) allowedTool(await session.tools(), tool.name, detail)
        known.add(session)
        ready.push(merged(item, await detailed(session, tool.name, args, fields)))
        done.add(item.id)
      })
    const tried = async (item: Queued, alone: boolean) => {
      if (stopped) return
      try {
        await ask(item)
      } catch (error) {
        if (!(error instanceof Trouble)) throw error
        if (!single.includes(error.problem)) stopped = error
        else if (!alone && ending.includes(error.problem)) again.push(item)
        else failed.set(item.id, error)
      }
    }
    await beside(now, details.beside, (x) => tried(x, false))
    for (const item of again.slice(0, details.alone)) await tried(item, true)
    // If it shows none at all, the server is to blame, and they can wait for it much longer.
    const none = failed.size > 1 && !done.size
    const left = waiting.flatMap((x): Queued[] => {
      const why = failed.get(x.id)
      if (done.has(x.id)) return []
      if (!why) return [x]
      const tries = x.tries + 1
      if (tries < (none && why.problem === 'toolFailed' ? details.most : details.tries))
        return [{ ...x, tries }]
      const { args: _, tries: __, ...item } = x
      ready.push(item)
      return []
    })
    return { ready, waiting: left, stopped: stopped ?? (none ? [...failed.values()][0] : undefined) }
  }
  async function round(entry: ToolAccount, before: State): Promise<{ letters: Letter[]; after: State }> {
    const plan = entry.config.feed
    const { plan: own } = agreed(plan)
    const started = Date.now()
    const clock = { now: started, last: before.last }
    const kept = new Map(letters(entry.id).map((x) => [x.id, x]))
    const seen = new Set(before.seen)
    let read = before.read
    let waiting = before.waiting
    let second: ServerTool | undefined
    let stopped: Trouble | undefined
    const ready: Ready[] = []
    await servers.use(plan.server, async (session) => {
      const tools = await session.tools()
      const tool = allowedTool(tools, plan.tool.name, plan.tool)
      const reading = (second = plan.detail && allowedTool(tools, plan.detail.name, plan.detail))
      const { items } = await listed(session, tool, plan, clock, async (reader, said) => {
        const words = unkeyed(own, said)
        const of = hash(JSON.stringify([reader, words]))
        if (read?.of !== of) {
          if (!extract) throw new Trouble('unreadable')
          const found = (await readBy(extract, reader, words)).map(({ key, ...x }) => ({ ...x, id: key }))
          read = { of, found }
        }
        return read.found.map((x) => ({ ...x, row: undefined }))
      })
      const newest = items.toSorted((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, keeps)
      // What the inbox let go long ago is not new, even if the server still shows it.
      const open = newest.filter((x) => !seen.has(markOfId(x.id)) || (!reading && kept.has(x.id)))
      if (!reading || !plan.detail) {
        ready.push(...open.map(({ row: _, ...x }) => x))
        return
      }
      const { args } = plan.detail
      const fresh = open.flatMap(({ row, ...x }): Queued[] => {
        try {
          return [{ ...x, args: filled(args, clock, reading, row), tries: 0 }]
        } catch {
          ready.push(x) // It has nothing to ask with, so it comes as it is.
          return []
        }
      })
      // What did not come lately lets the others go first.
      waiting = once([...fresh, ...waiting])
        .filter((x) => !seen.has(markOfId(x.id)))
        .sort((a, b) => a.tries - b.tries || (b.at ?? 0) - (a.at ?? 0))
        .slice(0, keeps)
    })
    if (second && waiting.length) {
      const found = await asked(plan, second, waiting)
      ready.push(...found.ready)
      waiting = found.waiting
      stopped = found.stopped
    }
    // Rules and server may have changed while it answered.
    agreed(plan)
    const found = ready.map(({ at, ...x }): Letter => ({
      ...x,
      at: at ?? kept.get(x.id)?.at ?? started,
      ...(at === undefined && { estimatedTime: true }),
      unread: true,
      recipient: ''
    }))
    for (const x of ready) seen.add(markOfId(x.id))
    return {
      letters: found,
      after: {
        last: started,
        tried: started,
        trouble: stopped?.problem,
        detail: stopped?.detail.slice(0, 2000) ?? '',
        seen: [...seen].slice(-4000),
        waiting,
        read
      }
    }
  }
  return {
    list: all,
    account,
    count: (id: string) => letters(id).length,
    has: (id: string) => all().some((x) => x.id === id),
    agreed,
    stateOf,
    async read(id: string) {
      const entry = account(id)
      const before = stateOf(id)
      // Whatever happens to this round, the next one waits for its time.
      s.set(stateKey(id), { ...before, tried: Date.now() })
      try {
        const { letters, after } = await round(entry, before)
        unsettled.set(id, after)
        return letters
      } catch (error) {
        const why = error instanceof Trouble ? error : new Trouble('network')
        if (all().some((x) => x.revision === entry.revision))
          s.set(stateKey(id), {
            ...before,
            tried: Date.now(),
            trouble: why.problem,
            detail: why.detail.slice(0, 2000)
          })
        throw why
      }
    },
    /** The letters are in the inbox, so they need not come again. */
    settle(id: string) {
      const after = unsettled.get(id)
      unsettled.delete(id)
      if (after) s.set(stateKey(id), after)
    },
    /** Those whose time has come. One that needs the person waits for the person. */
    due(now = Date.now()) {
      return all().filter(({ id, config }) => {
        const { tried, trouble } = stateOf(id)
        if (trouble && lasting.includes(trouble)) return false
        // A clock that was set back must not keep it waiting until it has caught up.
        return now < tried || now - tried >= config.feed.every * 60000
      })
    },
    /** Something about these servers changed, so what stood in the way may be gone. */
    wake(problem?: Problem) {
      for (const { id } of all()) {
        const { trouble, ...rest } = stateOf(id)
        if (trouble && lasting.includes(trouble) && (!problem || trouble === problem))
          s.set(stateKey(id), { ...rest, tried: 0, trouble: undefined, detail: '' })
      }
    },
    /** A new key has the name of its own, and the person who gave it agreed to the server with it. */
    rekeyed(server: string, { before, after }: { before: string; after: string }) {
      save(
        all().map((x) =>
          x.config.feed.server === server && x.config.feed.print === before
            ? { ...x, config: { ...x.config, feed: { ...x.config.feed, print: after } } }
            : x
        )
      )
    },
    install(name: string, plan: Feed, id?: string) {
      const feed = feedForm.parse(plan)
      agreed(feed)
      const old = id ? account(id) : undefined
      const entry = toolAccount.parse({
        id: old?.id ?? crypto.randomUUID(),
        revision: crypto.randomUUID(),
        organization: '',
        config: { name, service: 'mcp', allowWrite: false, feed }
      })
      // The same place read in another way goes on. Another place starts anew.
      const place = ({ server, tool, detail, fields }: Feed) =>
        JSON.stringify([server, tool.name, tool.args, fields.list, fields.id ?? detail?.args])
      const was = old?.config.feed
      const same = !!was && place(was) === place(feed)
      const again =
        !!was && JSON.stringify([was.fields, was.detail]) !== JSON.stringify([feed.fields, feed.detail])
      s.transaction(() => {
        save([entry, ...all().filter((x) => x.id !== entry.id)])
        if (old && !same) s.set('letters:' + entry.id, null)
        const before = stateOf(entry.id)
        const on = { ...before, tried: 0, trouble: undefined, detail: '' }
        if (again) {
          // Letters that are here are asked about once more, to be read in the new way.
          const here = new Set(letters(entry.id).map((x) => markOfId(x.id)))
          on.seen = before.seen.filter((x) => !here.has(x))
          on.waiting = []
        }
        s.set(stateKey(entry.id), same ? on : null)
      })
      return entry
    },
    /** Remembers a connection as it is, so that a change that fails can be taken back. */
    hold(id: string) {
      const entry = account(id)
      const [before, here] = [stateOf(id), letters(id)]
      return () =>
        s.transaction(() => {
          save(all().map((x) => (x.id === id ? entry : x)))
          s.set(stateKey(id), before)
          s.set('letters:' + id, here)
        })
    },
    change(id: string, config: { name?: string; every?: number }) {
      const entry = account(id)
      const feed = feedForm.parse({ ...entry.config.feed, ...(config.every && { every: config.every }) })
      const next = toolAccount.parse({
        ...entry,
        config: { ...entry.config, name: config.name ?? entry.config.name, feed }
      })
      save(all().map((x) => (x.id === id ? next : x)))
    },
    remove(id: string) {
      account(id)
      s.transaction(() => {
        save(all().filter((x) => x.id !== id))
        s.run('DELETE FROM settings WHERE k GLOB ?', 'inbox:' + id + ':*')
        s.set('letters:' + id, null)
      })
    }
  }
}
export type Feeds = ReturnType<typeof feeds>
