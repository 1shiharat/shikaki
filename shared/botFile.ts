import { z } from 'zod'
import { botLimits, hues } from '../core/bots/bot'
import { itemLimits } from '../core/bots/item'
import { happenings, routineLimits } from '../core/bots/routine'
import { skillLimits } from '../core/bots/skill'
import { hasSecret } from '../core/knowledge/collect'
import type { Bot } from './bots'

/** A bot larger than this is no bot. Its picture is the only part that may be big. */
export const fileMost = botLimits.picture + itemLimits.request * 40
const version = 1
/** No hour of its own stands here: another person has another one, and lives elsewhere. */
const when = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.enum(['cron', 'interval']), expr: z.string().min(1).max(100) }),
  z.strictObject({
    kind: z.literal('event'),
    event: z.enum(happenings),
    words: z.string().max(routineLimits.words)
  })
])
/**
 * A bot to give away: who it is and what it does by itself. What it remembers, where it works, with which
 * account and what it may do stay with its owner.
 */
const botFile = z.strictObject({
  shikaki: z.literal('bot'),
  version: z.literal(version),
  name: z.string().trim().min(1).max(botLimits.name),
  hue: z.enum(hues),
  seed: z.number().int().min(0).max(0xffffffff),
  picture: z
    .string()
    .max(botLimits.picture)
    .regex(/^(data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+)?$/),
  role: z.string().max(botLimits.role),
  skills: z.array(z.string().trim().min(1).max(skillLimits.name)).max(skillLimits.chosen),
  routines: z
    .array(
      z.strictObject({
        name: z.string().trim().max(60),
        body: z.string().trim().min(1).max(routineLimits.body),
        look: z.boolean(),
        when
      })
    )
    .max(routineLimits.routines)
})
export type BotFile = z.output<typeof botFile>

type Given = Pick<Bot, 'name' | 'hue' | 'seed' | 'skills' | 'routines'> & { picture: string; role: string }
/** The text of the file. Something that must not leave names the place where it stands. */
export function writeBot(bot: Given): { text: string } | { secret: string } {
  const file: BotFile = {
    shikaki: 'bot',
    version,
    name: bot.name,
    hue: bot.hue,
    seed: bot.seed,
    picture: bot.picture,
    role: bot.role,
    skills: bot.skills,
    routines: bot.routines.flatMap(({ name, body, look, offered, when: x }) =>
      // A suggestion is not agreed to yet, and something that happens once is over for somebody else.
      offered || x.kind === 'once'
        ? []
        : [{ name, body, look, when: x.kind === 'event' ? x : { kind: x.kind, expr: x.expr } }]
    )
  }
  const parts = [
    { name: bot.name, text: bot.name + '\n' + bot.role },
    ...file.routines.map((x) => ({
      name: x.name,
      text: [x.name, x.body, x.when.kind === 'event' ? x.when.words : ''].join('\n')
    }))
  ]
  const secret = parts.find((x) => hasSecret(x.text))
  return secret ? { secret: secret.name } : { text: JSON.stringify(botFile.parse(file), null, 2) + '\n' }
}
/** Reads such a file. Whatever is not known makes it unreadable, so that nothing comes in unseen. */
export function readBot(text: string): BotFile {
  if (text.length > fileMost) throw Error('Too large')
  let data: unknown
  try {
    data = JSON.parse(text.replace(/^\ufeff/, ''))
  } catch {
    throw Error('Unreadable')
  }
  const head = z.object({ shikaki: z.literal('bot'), version: z.number() }).safeParse(data).data
  if (head && head.version > version) throw Error('Newer')
  const found = botFile.safeParse(data)
  if (!found.success) throw Error('Unreadable')
  return found.data
}
