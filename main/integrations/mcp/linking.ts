import { randomUUID } from 'node:crypto'
import { hide, ordinary, secretsOf, unkeyed } from '../../../core/agents/masks'
import { shownPlace, visible, wholePlace, type ServerPlan } from '../../../core/agents/servers'
import { asksOf, markOf } from '../../../core/agents/tools'
import {
  detailKey,
  guess,
  guessList,
  held,
  nothing,
  pruned,
  refusal,
  rowsOf,
  sample,
  type Fields,
  type Sample
} from '../../../core/inbox/reading'
import { at, fill, Missing } from '../../../core/inbox/slots'
import { inputs, type Payload } from '../../../shared/ipc'
import {
  sameReader,
  type Feed,
  type FeedReply,
  type FeedRow,
  type LedgerRow,
  type Question,
  type Reader,
  type SeenRow,
  type Snag,
  type ToolRow,
  type Trial
} from '../../../shared/integrations/mcp'
import { Trouble } from '../../../shared/integrations/problems'
import { keysOf, wholeOf, type LedgerServer, type serverBook } from '../../agents/servers'
import { allowedTool, readBy, shapeOf } from './feeds'
import type { origins } from './origins'

/** How many items of a trial are also asked about one by one. */
const looks = 3
const remembered = 20
type Kept = {
  of: Pick<Feed, 'server' | 'print' | 'tool' | 'detail'>
  list?: Fields['list']
  words: string
  reader?: Reader
  shown: Trial
}
type Book = Pick<ReturnType<typeof serverBook>, 'ledger' | 'pick' | 'agree' | 'bring' | 'setKey' | 'scan'>
export const snagOf = (error: unknown): Snag => {
  if (error instanceof Trouble) return { problem: error.problem, detail: error.detail }
  throw error
}
/** All the person has to see of a server before it starts. */
const shownOf = (plan: ServerPlan) => {
  const given = Object.entries(plan.kind === 'program' ? plan.env : plan.headers)
  return {
    kind: plan.kind,
    place: wholePlace(plan),
    keys: keysOf(plan),
    settings: given.flatMap(([name, value]) =>
      value && ordinary(name, value) ? [{ name, value: visible(value) }] : []
    ),
    print: wholeOf(plan)
  }
}
const rowOf = ({ id, name, plan, agreed }: LedgerServer): LedgerRow => ({
  id,
  name,
  ...shownOf(plan),
  agreed
})

/** What leads to a connection: servers the person lets start, tools that only read, and a trial of one of them. */
export function linking(
  book: Book,
  { servers, feeds, may, extract }: ReturnType<typeof origins>,
  /** Brings the letters in, and tells how many there are. */
  fetch: (id: string) => Promise<number>
) {
  const trials = new Map<string, Kept>()
  /** What the last look at this computer found. */
  let scanned: Awaited<ReturnType<Book['scan']>>['seen'] = []
  /** Nothing starts before the person saw all of it and agreed, whatever else they allow elsewhere. */
  function reach(server: string) {
    const found = book.pick(server)
    if (!found) throw new Trouble('serverGone')
    if (!may(found.name)) throw new Trouble('rules')
    if (!found.agreed) throw new Trouble('serverChanged')
    return found
  }
  async function tools(server: string): Promise<ToolRow[]> {
    reach(server)
    const order = { reads: 0, unmarked: 1, writes: 2 }
    const list = await servers.use(server, (session) => session.tools())
    return list
      .map((tool) => ({
        name: tool.name,
        title: visible(tool.title ?? tool.annotations?.title ?? ''),
        help: tool.description ?? '',
        mark: markOf(tool),
        asks: asksOf(tool)
      }))
      .sort((a, b) => order[a.mark] - order[b.mark])
  }
  /** Asks once. Whoever calls this has the word of the person for exactly this question. */
  async function attempt(
    { server, tool: name, args, detail, list }: Question,
    /** The tools the person was warned about. Any other one has to say that it only reads. */
    warned?: string[]
  ): Promise<Trial> {
    const { print, plan } = reach(server)
    const secrets = secretsOf(plan)
    const clean = (text: string) => hide(text, secrets)
    const clock = { now: Date.now() }
    return servers.use(server, async (session) => {
      const offered = await session.tools()
      const tool = allowedTool(offered, name)
      const second = detail && allowedTool(offered, detail.tool)
      for (const x of [tool, second])
        if (x && warned && markOf(x) === 'unmarked' && !warned.includes(x.name))
          throw new Trouble('toolChanged')
      const agreed = (x: typeof tool) => ({ name: x.name, shape: shapeOf(x), marked: markOf(x) === 'reads' })
      const reply = held(await session.call(name, fill(args, clock, tool.inputSchema)))
      const value = structuredClone(reply.value)
      const place = list ?? guessList(value)
      const wrong = !rowsOf(value, place)?.some((x) => !refusal(x)) && refusal(value)
      if (typeof wrong === 'string') throw new Trouble('toolFailed', wrong)
      if (second && detail) {
        const rows = (rowsOf(value, place) ?? []).slice(0, looks)
        let lacking = 0
        for (const row of rows)
          try {
            const answer = held(
              await session.call(second.name, fill(detail.args, clock, second.inputSchema, row))
            )
            row[detailKey] = answer.value ?? answer.words
          } catch (error) {
            // One that has nothing to ask with comes as it is, in every round as well.
            if (!(error instanceof Missing)) throw error
            if (++lacking === rows.length) throw new Trouble('valueMissing')
          }
      }
      const shown: Trial = {
        trial: randomUUID(),
        ...(value !== undefined && { value: pruned(value, clean) }),
        words: clean(reply.words).slice(0, 20000),
        fields: guess(value, place)
      }
      if (value === undefined && nothing(reply.words)) shown.value = []
      keep({
        of: {
          server,
          print,
          tool: { ...agreed(tool), args },
          ...(second && detail && { detail: { ...agreed(second), args: detail.args } })
        },
        ...(second && { list: place }),
        words: reply.words,
        shown
      })
      return shown
    })
  }
  function keep(trial: Kept) {
    trials.set(trial.shown.trial, trial)
    for (const id of [...trials.keys()].slice(0, -remembered)) trials.delete(id)
  }
  /** How a trial would look in the inbox, with the places somebody chose as far as there is something in them. */
  function looked(id: string, wanted?: Partial<Fields>) {
    const { shown, list, of, reader } = trialOf(id)
    const place = list ?? wanted?.list
    const rows = place && shown.value !== undefined ? rowsOf(shown.value, place) : undefined
    const base = rows?.length ? guess(shown.value, place) : shown.fields
    const row = rows?.[0]
    const good = Object.entries(wanted ?? {}).filter(
      ([part, where]) => part !== 'list' && where && row && at(row, where) !== undefined
    )
    const fields: Fields = { ...base, ...Object.fromEntries(good) }
    const samples =
      shown.found ?? (rowsOf(shown.value, fields.list) ?? []).slice(0, looks).map((x) => sample(x, fields))
    const wordsOnly = shown.value === undefined
    return { fields, samples: samples.slice(0, looks), wordsOnly, of, list: place, reader }
  }
  const trialOf = (id: string) => {
    const found = trials.get(id)
    if (!found) throw Error('File changed')
    return found
  }
  async function read(id: string, reader: Reader): Promise<Trial> {
    const kept = trialOf(id)
    const { plan } = reach(kept.of.server)
    const found: Sample[] = await readBy(extract, reader, unkeyed(plan, kept.words)).catch((error) => {
      throw error instanceof Trouble ? new Trouble(error.problem, unkeyed(plan, error.detail)) : error
    })
    const shown = { ...kept.shown, found: found.slice(0, 20), reader }
    trials.set(id, { ...kept, reader, shown })
    return shown
  }
  /** Only what was tried can be connected, exactly as it was tried. */
  async function connect(p: {
    trial: string
    id?: string
    name: string
    fields: Fields
    every: number
    reader?: Reader
  }) {
    const { of, list, reader, shown } = trialOf(p.trial)
    // The text goes to the AI that was shown, and that one has read the samples.
    if (!sameReader(reader, p.reader)) throw Error('File changed')
    reach(of.server)
    const fields = { ...p.fields, ...(list && { list }) }
    if (!reader && (shown.value === undefined || !(fields.subject || fields.body)))
      throw new Trouble('unreadable')
    const back = p.id ? feeds.hold(p.id) : undefined
    const { id } = feeds.install(p.name, { ...of, fields, every: p.every, ...(reader && { reader }) }, p.id)
    try {
      return { id, count: await fetch(id) }
    } catch (error) {
      // As if it had never been pressed: nothing new is there twice, and nothing that was there is lost.
      if (back) back()
      else feeds.remove(id)
      throw error
    }
  }
  async function seen(sid?: number): Promise<SeenRow[]> {
    const names = new Set(book.ledger().map((x) => x.name))
    scanned = (await book.scan(sid)).seen
    return scanned.map(({ name, from, file, plan }) => ({
      name,
      from,
      file,
      ...shownOf(plan),
      known: names.has(name)
    }))
  }
  /** Copies one that was found, as the person saw it, and lets it start. */
  async function bring({
    sid,
    name,
    file,
    print
  }: {
    sid?: number
    name: string
    file: string
    print: string
  }) {
    const found = (await book.scan(sid)).seen.find((x) => x.name === name && x.file === file)
    if (!found || wholeOf(found.plan) !== print) throw Error('File changed')
    if (!may(name)) throw new Trouble('rules')
    const id = book.bring(name, found.plan)
    book.agree(id, print)
    return id
  }
  const rows = (): FeedRow[] =>
    feeds.list().map(({ id, config: { name, feed } }) => {
      const { last, trouble, detail } = feeds.stateOf(id)
      return {
        id,
        name,
        server: { id: feed.server, name: book.pick(feed.server)?.name ?? '' },
        tool: feed.tool.name,
        every: feed.every,
        reader: feed.reader,
        last,
        trouble: trouble && { problem: trouble, detail },
        feed
      }
    })
  function giveKey(server: string, name: string, value: string) {
    // People copy the key alone, and this header wants a word before it.
    const whole = /^authorization$/i.test(name) && !/\s/.test(value) ? 'Bearer ' + value : value
    feeds.rekeyed(server, book.setKey(server, name, whole))
    feeds.wake('needsKey')
    feeds.wake('needsLogin')
  }
  async function act({ command: c }: Payload<'feeds'>): Promise<FeedReply> {
    switch (c.do) {
      case 'list':
        return { feeds: rows() }
      case 'change':
        feeds.change(c.id, c)
        return { feeds: rows() }
      case 'remove':
        feeds.remove(c.id)
        return { feeds: rows() }
      case 'servers':
        return { servers: book.ledger().map(rowOf) }
      case 'seen':
        return { seen: await seen(c.sid) }
      case 'bring':
        return { server: await bring(c), servers: book.ledger().map(rowOf) }
      case 'agree':
        book.agree(c.server, c.print)
        return { servers: book.ledger().map(rowOf) }
      case 'key':
        giveKey(c.server, c.name, c.value)
        return { servers: book.ledger().map(rowOf) }
      case 'tools':
        return { tools: await tools(c.server) }
      case 'try':
        return { trial: await attempt(c.question, c.warned) }
      case 'trial':
        return { trial: trialOf(c.trial).shown }
      case 'read':
        return { trial: await read(c.trial, c.reader) }
      case 'connect':
        return { linked: await connect(c), feeds: rows() }
    }
  }
  return {
    /** What an AI may know of the servers: their names and places, but nothing secret in them. */
    outward: () => ({
      ledger: book.ledger().map(({ id, name, plan, agreed }) => ({
        id,
        name,
        place: shownPlace(plan),
        allowed: may(name),
        ready: agreed
      })),
      found: scanned.map(({ name, from, plan }) => ({ name, from, place: shownPlace(plan) }))
    }),
    /** Every value that must not reach an AI, wherever it turns up. */
    secrets: () =>
      [...book.ledger(), ...scanned].flatMap((x) => secretsOf(x.plan)).sort((a, b) => b.length - a.length),
    row: (server: string) => {
      const found = book.ledger().find((x) => x.id === server)
      return found && rowOf(found)
    },
    agree: (server: string, print: string) => book.agree(server, print),
    count: feeds.count,
    looked,
    read,
    tools,
    attempt,
    connect,
    seen,
    bring,
    rows,
    giveKey,
    reach,
    actions: {
      feeds: [
        inputs.feeds,
        (p: Payload<'feeds'>) => act(p).catch((error: unknown): FeedReply => ({ snag: snagOf(error) }))
      ] as const
    }
  }
}
export type Linking = ReturnType<typeof linking>
