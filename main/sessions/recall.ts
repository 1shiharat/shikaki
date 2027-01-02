import { readable, type Received } from '../../core/bots/handoff'
import type { ChatMessage } from '../../shared/model'
import type { Store } from '../context'

/** Turns of speech. What was done in between does not count as one. */
const most = 16
/** Words may take this much of a request, and what was done this much besides. */
const room = { words: 128_000, steps: 16_000 }
const people = ['user', 'added', 'cause', 'handed']
const speech = [...people, 'assistant', 'quiet', 'handoff']
const unsaid = ['woke', 'compacted', 'goal', 'lapsed', 'own']

/** What bots said to each other, for an AI that hears of it later. */
function passage({ role, body }: Pick<ChatMessage, 'role' | 'body'>) {
  if (role === 'handoff') return '(a bot was asked here) ' + readable(body).slice(-4000)
  const x = JSON.parse(body) as Received
  return x.kind === 'back' ? `(the bot “${x.name}” answered) ${x.text.slice(-6000)}` : `(told) ${x.text}`
}
function line(m: ChatMessage) {
  if (m.role === 'cause') return 'user: ' + JSON.parse(m.body).body
  if (m.role === 'handed' || m.role === 'handoff') return passage(m)
  if (m.role === 'quiet') return 'assistant: (nothing the person had to know) ' + m.body.slice(-2000)
  if (!speech.includes(m.role)) return m.role + ': ' + m.body.slice(-2000)
  return (m.role === 'added' ? 'user' : m.role) + ': ' + m.body.slice(-8000)
}
/** The conversation so far, in words. What the person said last is always in it, however much was done since. */
export function recall(s: Store, sid: number) {
  const marks = (list: string[]) => list.map(() => '?').join()
  const spoken = s.all<{ id: number; role: string }>(
    `select id,role from messages where sid=? and role in (${marks(speech)}) order by id desc limit 2000`,
    sid,
    ...speech
  )
  const asked =
    s.get<{ id: number | null }>(
      `select max(id) id from messages where sid=? and role in (${marks(people)})`,
      sid,
      ...people
    )?.id ?? 0
  let turns = 0
  let from = asked
  let after = ''
  for (const { id, role } of spoken) {
    // An answer goes on below each of its steps, and is one answer all the same.
    if (role !== 'assistant' || after !== role) turns++
    if (turns > most) break
    after = role
    from = Math.min(from, id)
  }
  const words = s.all<ChatMessage>(
    // What was asked last comes first, so there is always room for it.
    `select * from messages where sid=? and id>=? and role in (${marks(speech)}) order by id=? desc,id desc limit 2000`,
    sid,
    from,
    ...speech,
    asked
  )
  const steps = s.all<ChatMessage>(
    `select * from messages where sid=? and id>=? and role not in (${marks([...speech, ...unsaid])}) order by id desc limit 200`,
    sid,
    from,
    ...speech,
    ...unsaid
  )
  /** The newest first, until there is no room left. */
  const fit = (list: ChatMessage[], left: number) =>
    list.flatMap((m) => {
      const text = line(m) + '\n'
      left -= text.length
      return left >= 0 ? [{ id: m.id, text }] : []
    })
  return [...fit(words, room.words), ...fit(steps, room.steps)].sort((a, b) => a.id - b.id)
}
