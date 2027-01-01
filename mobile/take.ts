import type { ChatMessage } from '../shared/model'
import type { PhoneChat, PhoneList, PhoneNews } from '../shared/phone'

export type Line = 'begin' | 'on' | 'lost' | 'over'
/** One conversation as the phone knows it. Without `chat` it cannot be shown any more. */
export type Held = { sid: number; chat: PhoneChat | null; messages: ChatMessage[] }
export type Known = { line: Line; list?: PhoneList; talks: ReadonlyMap<number, Held> }

/** Takes what is new and keeps every message that stayed the same, so that only new ones are drawn. */
export function take(old: Known, news: PhoneNews, sid?: number): Known {
  const next: Known = { ...old, line: 'on', list: news.list ?? old.list }
  if (sid === undefined) return next
  const before = old.talks.get(sid)
  const chat = news.chat === undefined ? (before?.chat ?? null) : news.chat
  const kept = new Map(before?.messages.map((m) => [m.id, m]))
  const messages = news.messages
    ? news.messages.flatMap((m) => (typeof m === 'number' ? (kept.get(m) ?? []) : m))
    : (before?.messages ?? [])
  if (before && before.chat === chat && before.messages === messages) return next
  const talks = new Map(old.talks)
  talks.delete(sid)
  talks.set(sid, { sid, chat, messages })
  // The latest ones open at once when one comes back to them.
  if (talks.size > 12) talks.delete(talks.keys().next().value!)
  return { ...next, talks }
}
