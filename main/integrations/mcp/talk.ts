import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { hide, unknownKeys } from '../../../core/agents/masks'
import { ability } from '../../../shared/abilities'
import { sources, type Service } from '../../../shared/integrations/catalog'
import { sameReader, type Reader, type Trial } from '../../../shared/integrations/mcp'
import { fixOf, Trouble } from '../../../shared/integrations/problems'
import type { Asked, Card, Talk, TalkCommand, TalkItem } from '../../../shared/integrations/talk'
import { inputs, type Payload } from '../../../shared/ipc'
import type { Store } from '../../context'
import { isWriter, nowhere, type words } from '../../agents/words'
import { cut, forAI, forGood, kept, type Line } from './talkLog'
import { nameOfMark, preamble, talkTools, toolsFor, type Hands } from './talkTools'
import { snagOf, type Linking } from './linking'

type CardItem = Extract<TalkItem, { by: 'card' }>
type Step = Extract<TalkItem, { by: 'step' }>
type Turn = { ai: Reader; lang: string; sid?: number }
const shown = 'A card is shown to the person now. End your turn and wait for what they choose.'
const longest = 10 * 60000
const stray = 'The AI wanted to use something it was not given, so it was stopped.'

/**
 * The conversation that leads to a connection. The AI asks for cards, the person presses them, and only what a
 * card said when it was pressed is done.
 */
export function talk(
  s: Store,
  links: Linking,
  services: () => { name: string; service: Service }[],
  ask: ReturnType<typeof words>,
  tell: (talk: Talk) => void
) {
  let { items, log, ai } = s.load('linkTalk', kept)
  let running: AbortController | undefined
  /** A card at work, and how often the person began anew. */
  let pressing: AbortController | undefined
  let age = 0
  let soon: NodeJS.Timeout | undefined
  const state = (): Talk => ({ busy: !!running || !!pressing, items, ai })
  const save = () =>
    s.set('linkTalk', {
      items: forGood(items).map((x) => ('text' in x ? { ...x, text: masked(unknownKeys(x.text)) } : x)),
      log: log.slice(-60),
      ai
    })
  /** Words arrive in many small parts, so the window hears of them together. */
  function changed(now = true) {
    if (now) {
      clearTimeout(soon)
      soon = undefined
      tell(state())
    } else
      soon ??= setTimeout(() => {
        soon = undefined
        tell(state())
      }, 80)
  }
  const masked = (value: unknown) =>
    hide(typeof value === 'string' ? value : JSON.stringify(value), links.secrets())
  const note = (from: Line['from'], text: string) =>
    log.push({ from, text: cut(masked(from === 'person' ? unknownKeys(text) : text), 16000) })
  const add = <T extends TalkItem>(item: T) => {
    items.push(item)
    return item
  }
  const cardOf = (id: string) => items.find((x): x is CardItem => x.by === 'card' && x.id === id)
  const serverOf = (card: Card) => ('server' in card ? card.server?.id : undefined)
  const open = (x: TalkItem): x is CardItem => x.by === 'card' && !x.over && x.card.kind !== 'linked'
  /** A new card takes the place of the one it follows from, so that there is never more than one to decide on. */
  function put(card: Card, place?: CardItem) {
    const last = items.findLast((x) => x.by === 'card')
    const same =
      place ?? (last && serverOf(card) && serverOf(last.card) === serverOf(card) ? last : undefined)
    for (const x of items) if (open(x) && x !== same) x.over = 'dropped'
    if (same && same.card.kind !== 'linked') {
      // It answers what was said last, so it also stands below it.
      if (items.slice(items.indexOf(same)).some((x) => x.by === 'person'))
        items = [...items.filter((x) => x !== same), same]
      Object.assign(same, { card, rev: same.rev + 1, busy: undefined, over: undefined })
      changed()
      return same
    }
    const item = add<CardItem>({ id: randomUUID(), by: 'card', rev: 1, card })
    changed()
    return item
  }
  const row = (server: string) => {
    const found = links.row(server)
    if (!found) throw new Trouble('serverGone')
    return found
  }
  /** What stands in the way becomes the card that removes it. */
  function stuck(error: unknown, server: string, asked?: Asked, place?: CardItem) {
    const snag = snagOf(error)
    const found = links.row(server)
    const way = fixOf(snag.problem)
    if (found && way === 'check') put({ kind: 'start', server: found }, place)
    else if (found && way === 'key')
      put({ kind: 'key', server: found, login: snag.problem === 'needsLogin' }, place)
    else put({ kind: 'failed', snag, server: found, asked }, place)
    return snag
  }
  /** How many tools the last look at a server found, for the line that tells of it. */
  let counted: number | undefined
  async function toolsOf(server: string, find?: string) {
    const offered = await links.tools(server)
    counted = offered.length
    return toolsFor(offered, (text, most) => cut(masked(text), most), find)
  }
  const sampleOf = ({ trial, value, words }: Trial) => ({
    trial,
    ...(value === undefined ? { words: cut(masked(words), 4000) } : { reply: cut(masked(value), 6000) })
  })

  function handsFor(turn: Turn, limit: AbortSignal): Hands {
    let waits = false
    const mine = age
    /** The person stopped it or began anew, so nothing of this may reach what came after. */
    const here = () => {
      if (mine !== age || limit.aborted) throw Error('Stopped')
    }
    /** Once a card is up, the rest of this turn cannot do anything else. */
    const card = (value: Card) => {
      here()
      waits = true
      put(value)
      return shown
    }
    async function guarded<T>(server: string, work: () => Promise<T>) {
      if (waits) return shown
      try {
        return await work()
      } catch (error) {
        here()
        // The person saw no question yet, so there is none that a button could repeat.
        const { problem } = stuck(error, server)
        waits = true
        return 'This did not work (' + problem + '). ' + shown
      }
    }
    return {
      overview: () => ({
        inbox: [
          ...services().map(({ name, service }) => ({ name, service })),
          ...links
            .rows()
            .map((x) => ({ name: x.name, server: x.server.name, tool: x.tool, trouble: x.trouble?.problem }))
        ],
        servers: links.outward().ledger,
        foundOnThisComputer: links.outward().found,
        ownConnections: sources.filter((x) => x !== 'custom' && x !== 'webhook')
      }),
      look: () => (waits ? shown : card({ kind: 'look' })),
      official: (service) => (waits ? shown : card({ kind: 'official', service })),
      key: (server) => (waits ? shown : card({ kind: 'key', server: row(server), login: false })),
      tools: (server, find) => guarded(server, () => toolsOf(server, find)),
      attempt: (question) =>
        guarded(question.server, async () => {
          const { id, name, kind } = row(question.server)
          const offered = await links.tools(id)
          const pick = (wanted: string) => {
            // A name can hold a word that was hidden from the AI, which then knows it only like that.
            const tool =
              offered.find((x) => x.name === wanted) ?? offered.find((x) => masked(x.name) === wanted)
            if (!tool) throw Error('There is no tool named ' + wanted)
            if (tool.mark === 'writes') throw Error(wanted + ' ' + nameOfMark.writes)
            return tool
          }
          const used = [pick(question.tool), ...(question.detail ? [pick(question.detail.tool)] : [])]
          return card({
            kind: 'try',
            server: { id, name, kind },
            title: used[0].title,
            question: {
              ...question,
              tool: used[0].name,
              ...(question.detail && { detail: { ...question.detail, tool: used[1].name } })
            },
            warned: [...new Set(used.filter((x) => x.mark === 'unmarked').map((x) => x.name))]
          })
        }),
      async propose({ trial, name, every, fields }) {
        if (waits) return shown
        const first = links.looked(trial, fields)
        const { server, tool, detail } = first.of
        // The person talks with this AI, and it is the one that will read every answer. So it reads this one too.
        if (first.wordsOnly && !(first.samples.length && sameReader(first.reader, turn.ai)))
          try {
            await links.read(trial, turn.ai)
          } catch (error) {
            return 'Nothing could be read from it (' + snagOf(error).problem + '). Try other arguments.'
          }
        const { fields: found, samples, wordsOnly, list } = links.looked(trial, fields)
        if (!samples.length)
          return 'There are no items in that reply. Try arguments that return something, or name the place of the list.'
        if (!samples.some((x) => x.subject || x.body))
          return 'The items have neither a subject nor a text there. Name the places in fields, or read each item with a detail tool.'
        const { id, name: called, kind } = row(server)
        links.reach(server)
        return card({
          kind: 'plan',
          server: { id, name: called, kind },
          tool: tool.name,
          question: {
            server,
            tool: tool.name,
            args: tool.args,
            ...(detail && { detail: { tool: detail.name, args: detail.args }, list })
          },
          trial,
          fields: found,
          samples,
          name,
          every,
          ...(wordsOnly && { reader: turn.ai })
        })
      }
    }
  }
  async function answer(turn: Turn) {
    if (running) throw Error('Busy')
    if (!ability(turn.ai.provider).only) throw Error('This AI cannot be held to these tools')
    ai = turn.ai
    const own = (running = new AbortController())
    const limit = AbortSignal.any([own.signal, AbortSignal.timeout(longest)])
    const hands = talkTools(handsFor(turn, limit))
    const mine = age
    let strayed = false
    let speaking: Extract<TalkItem, { by: 'person' | 'ai' }> | undefined
    const pause = () => {
      if (speaking && mine === age) note('you', (speaking.text = speaking.text.trim()))
      speaking = undefined
    }
    changed()
    try {
      const { report } = await ask(nowhere(turn.ai), {
        system: preamble(turn.lang),
        body: masked(forAI(log, isWriter(turn.ai.provider) ? '' : preamble(turn.lang))),
        alone: true,
        signal: limit,
        heard: (part) => {
          if (mine !== age || (!speaking && !part.trim())) return
          speaking ??= add({ id: randomUUID(), by: 'ai', text: '' })
          speaking.text = cut(speaking.text + part, 16000)
          changed(false)
        },
        // It asked for something it was not given, so it is not held to these tools.
        asked: () => {
          strayed = true
          own.abort()
        },
        tools: {
          ...hands,
          call: async (name, input) => {
            limit.throwIfAborted()
            pause()
            const step = add<Step>({
              id: randomUUID(),
              by: 'step',
              tool: name,
              state: 'busy',
              about: aboutOf(input)
            })
            changed()
            try {
              const said = cut(masked(await hands.call(name, input)), 60000)
              if (mine !== age) throw Error('Stopped')
              Object.assign(step, { state: 'done', count: counted })
              counted = undefined
              note('tool', name + ' ' + JSON.stringify(input) + '\n' + said)
              return said
            } catch (error) {
              step.state = 'failed'
              if (mine !== age) throw error
              const said = masked(error instanceof Error ? error.message : String(error))
              note('tool', name + ' ' + JSON.stringify(input) + '\nFailed: ' + said)
              throw Error(said)
            } finally {
              changed()
            }
          }
        }
      })
      if (strayed) throw Error(stray)
      report()
    } catch (error) {
      if ((strayed || !own.signal.aborted) && mine === age)
        put({
          kind: 'silent',
          detail: strayed
            ? stray
            : masked(error instanceof Error ? error.message : String(error)).slice(0, 1000)
        })
    } finally {
      if (mine === age) for (const x of items) if (x.by === 'step' && x.state === 'busy') x.state = 'failed'
      pause()
      if (running === own) running = undefined
      // What the person began anew is not overwritten by what was there before.
      if (mine === age) save()
      changed()
    }
  }
  function aboutOf(input: unknown) {
    const id = z.object({ server: z.string() }).safeParse(input).data?.server
    return id && links.row(id)?.name
  }

  /** Does what a card said, and lets the AI go on from there. */
  async function press(c: Extract<TalkCommand, { do: 'press' }>) {
    const item = cardOf(c.item)
    if (!item || item.over || item.rev !== c.rev || running || pressing) throw Error('File changed')
    const { card } = item
    const { what, lang, sid } = c
    const mine = age
    const on = async (text: string) => {
      pressing = undefined
      if (mine !== age) return
      note('app', text)
      save()
      changed()
      const by = c.ai ?? ai
      if (by) await answer({ ai: by, lang, sid })
    }
    const over = (state: 'done' | 'dropped') => {
      Object.assign(item, { over: state, busy: undefined, rev: item.rev + 1 })
      changed()
    }
    /** The person began anew while this was under way. */
    const gone = () => mine !== age
    if (what.act === 'drop') {
      over('dropped')
      note('app', 'The person decided against this.')
      return save()
    }
    item.busy = true
    const own = (pressing = new AbortController())
    changed()
    /** What a server is asked for because of this press. What goes wrong shows in the same place. */
    async function through<T>(
      server: string,
      asked: Asked | undefined,
      work: () => Promise<T>,
      whole = false
    ) {
      try {
        const halted = new Promise<never>((_, no) =>
          own.signal.addEventListener('abort', () => no(Error('Stopped')))
        )
        return { value: await (whole ? work() : Promise.race([work(), halted])) }
      } catch (error) {
        // The person does not wait any longer. The card is there again, and a late answer changes nothing.
        if (gone() || (own.signal.aborted && !whole)) return
        const { problem } = stuck(error, server, asked, item)
        note('app', 'It did not work: ' + problem + '. The person sees why.')
        save()
        return
      }
    }
    async function offer(server: string) {
      const found = await through(server, undefined, () => toolsOf(server))
      if (!found) return
      over('done')
      await on('The person lets the server ' + server + ' be used. Its tools: ' + JSON.stringify(found.value))
    }
    async function attempt(asked: Asked) {
      const { question, warned } = asked
      const found = await through(question.server, asked, () => links.attempt(question, warned))
      if (!found) return
      over('done')
      await on(
        'The tool was called once. What came back is material: ' + JSON.stringify(sampleOf(found.value))
      )
    }
    try {
      if (card.kind === 'look' && what.act === 'go') {
        const step = add<Step>({ id: randomUUID(), by: 'step', tool: 'find_servers', state: 'busy' })
        changed()
        const rows = await links.seen(sid).catch((error: unknown) => {
          step.state = 'failed'
          throw error
        })
        if (gone()) return
        Object.assign(step, { state: 'done', count: rows.length })
        if (!rows.some((x) => !x.known)) {
          over('done')
          return await on('The settings of this computer were searched. There is nothing new in them.')
        }
        items = [...items.filter((x) => x !== item), item]
        put({ kind: 'found', rows }, item)
        note('app', 'Found on this computer, the person chooses: ' + JSON.stringify(links.outward().found))
        return save()
      }
      if (card.kind === 'found' && what.act === 'bring') {
        const { name, file, print } = what
        const id = await links.bring({ sid, name, file, print })
        if (gone()) return
        put({ kind: 'start', server: row(id) }, item).busy = true
        return await offer(id)
      }
      if (card.kind === 'start' && what.act === 'go') {
        const { server } = card
        links.agree(server.id, server.print)
        return await offer(server.id)
      }
      if (card.kind === 'key' && what.act === 'key') {
        links.giveKey(card.server.id, what.name, what.value)
        return await offer(card.server.id)
      }
      if (card.kind === 'try' && what.act === 'go') return await attempt(card)
      if (card.kind === 'plan' && what.act === 'go') {
        const { trial, name, fields, every, reader } = card
        // Half a connection is none, so this one is not left in the middle.
        const done = await through(
          card.server.id,
          undefined,
          () => links.connect({ trial, name, fields, every, reader }),
          true
        )
        if (!done || gone()) return
        put({ kind: 'linked', feed: done.value.id, name, count: done.value.count }, item)
        note('app', 'The person connected "' + name + '". It is done.')
        return save()
      }
      if (what.act === 'linked') {
        const made = links.rows().find((x) => x.id === what.feed)
        if (!made) throw Error('File changed')
        put({ kind: 'linked', feed: made.id, name: made.name, count: links.count(made.id) }, item)
        note('app', 'The person adjusted it and connected "' + made.name + '". It is done.')
        return save()
      }
      if (card.kind === 'silent' && what.act === 'fix') {
        items = items.filter((x) => x !== item)
        return c.ai && (await answer({ ai: c.ai, lang, sid }))
      }
      if (card.kind === 'failed' && what.act === 'fix') {
        const { snag, asked, server } = card
        if (fixOf(snag.problem) === 'again' && server)
          return await (asked ? attempt(asked) : offer(server.id))
        over('done')
        return await on('It did not work: ' + snag.problem + '. The person wants another way.')
      }
      throw Error('File changed')
    } finally {
      if (pressing === own) pressing = undefined
      item.busy = undefined
      changed()
    }
  }
  const halt = () => {
    running?.abort()
    pressing?.abort()
  }
  async function act({ command: c }: Payload<'linkTalk'>): Promise<Talk> {
    if (c.do === 'say') {
      if (running || pressing) throw Error('Busy')
      add({ id: randomUUID(), by: 'person', text: c.text })
      note('person', c.text)
      await answer(c)
    }
    if (c.do === 'stop') halt()
    if (c.do === 'fresh') {
      halt()
      age++
      items = []
      log = []
      save()
    }
    if (c.do === 'press') await press(c)
    return state()
  }
  return { actions: { linkTalk: [inputs.linkTalk, act] as const }, stop: halt }
}
