import { createHash } from 'node:crypto'
import path from 'node:path'
import { z } from 'zod'
import { limits } from '../../core/knowledge/model'
import { matching, premise, tag, type Kept } from '../../core/knowledge/premise'
import type { Skill } from '../../core/bots/skill'
import { placeOfBot } from '../../core/bots/bot'
import type { Thread } from '../../shared/model'
import type { Store } from '../context'
import type { Knowledge } from './store'

const mark = z.object({ remote: z.string(), stamp: z.string(), given: z.array(z.string()) }).nullish()
const key = (sid: number) => 'told:' + sid
/** The built-in model reads about ten kilobytes, and needs most of them for the request. */
const room = (provider: string) => (provider === 'offline' ? 1600 : limits.premise)
const nothing = `<${tag}>\nThe person removed what Shikaki kept for this conversation. Earlier blocks like this one no longer apply.\n</${tag}>`
const again = 'This replaces every earlier block like it.'

type Me = { id: number; name: string; skills: Skill[] }
export function kept(base: Knowledge, root: string, bot?: Me): Kept {
  const folder = base.find(root)
  const own = bot && base.folder(placeOfBot(bot.id))
  return {
    ...(own && {
      bot: { name: bot.name, role: own.instructions, memories: base.memories(own.id), skills: bot.skills }
    }),
    person: base.memories(null),
    ...(folder && {
      folder: {
        name: path.basename(folder.place) || folder.place,
        instructions: folder.instructions,
        memories: base.memories(folder.id),
        sources: base.texts(folder.id)
      }
    })
  }
}
/**
 * Decides what an AI has to be told before a request, or without one when it went on by itself.
 * An AI that stays with its conversation hears it once, and then only what is new.
 */
export function tell(s: Store, base: Knowledge, botOf: (sid: number) => Me | undefined = () => undefined) {
  return function (t: Thread, body?: string) {
    // A command only counts at the very start of a request. The next request brings the rest.
    if (body === undefined || /^\/\S/.test(body))
      return {
        own: <T>(change: () => T) => change(),
        whole: '',
        news: '',
        settle(_: string | null | undefined, shortened: boolean) {
          if (shortened) s.set(key(t.id), null)
        }
      }
    const now = Date.now()
    const began = t.remote
    const max = room(t.provider)
    const bot = botOf(t.id)
    const all = kept(base, t.root, bot)
    const holds = premise(all, now, max)
    const seal = (text: string) => createHash('sha256').update(text).digest('hex')
    let stamp = seal(holds)
    let known: z.output<typeof mark>
    try {
      known = s.load(key(t.id), mark)
    } catch {
      known = undefined
    }
    if (known?.remote !== t.remote) known = undefined
    const same = known?.stamp === stamp
    const given = new Set(same ? known!.given : [])
    const passages = matching(all, body, given, now, max)
    const every = matching(all, body, new Set(), now, max)
    const news = same
      ? ''
      : holds
        ? known
          ? holds.replace(`<${tag}>\n\n`, `<${tag}>\n\n${again}\n\n`)
          : holds
        : known
          ? nothing
          : ''
    const join = (...parts: string[]) =>
      parts
        .filter(Boolean)
        .map((x) => x + '\n\n')
        .join('')
    return {
      whole: join(holds, every.text),
      news: join(news, passages.text),
      /** What a bot changes about itself during the request is nothing it has to be told. */
      own<T>(change: () => T) {
        const latest = () => seal(premise(kept(base, t.root, bot), now, max))
        const same = latest() === stamp
        const result = change()
        if (same) stamp = latest()
        return result
      },
      /** The request arrived, so the AI knows it now, unless it made its memory shorter since. */
      settle(remote: string | null | undefined, shortened: boolean) {
        if (!remote || shortened) return s.set(key(t.id), null)
        // An AI that had to begin again only heard what came with this request.
        const heard = remote === began ? [...given, ...passages.keys] : every.keys
        s.set(key(t.id), { remote, stamp, given: heard.slice(-500) })
      }
    }
  }
}
