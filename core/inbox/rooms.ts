import { z } from 'zod'
export const stages = ['waiting', 'reviewing', 'due', 'readonly', 'running', 'done'] as const
export const preference = z.strictObject({
  stage: z.enum(stages),
  topic: z.string().max(180),
  draft: z.string().max(16000),
  snooze: z.number().nonnegative(),
  deadline: z.number().nonnegative(),
  read: z.boolean(),
  manual: z.boolean().optional()
})
export const rule = z.strictObject({
  mode: z.enum(['notify', 'draft', 'confirm', 'auto']),
  tone: z.string().max(1000),
  condition: z.string().max(256),
  recipient: z.string().max(256),
  template: z.string().max(4000),
  limit: z.number().int().min(0).max(20)
})
export type Preference = z.output<typeof preference>
export type Rule = z.output<typeof rule>
export const initial: Preference = {
  stage: 'readonly',
  topic: '',
  draft: '',
  snooze: 0,
  deadline: 0,
  read: false
}
export const noRule: Rule = {
  mode: 'confirm',
  tone: '',
  condition: '',
  recipient: '',
  template: '',
  limit: 0
}
export function topic(subject: string) {
  return subject
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^(\s*(re|fw|fwd)\s*:\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}
export type Source = {
  id: string
  sender: string
  subject: string
  body: string
  at: number
  recipient: string
}
/**
 * Words that ask for something, by language. A wrong guess only puts a message in the other tab, and
 * the person can move it, so clear requests matter more than rare ones.
 */
const requests = [
  /(?:ます|です|せん|でした|ました|でしょう|いい|よい|ない)か(?=[。.!！\s」]|$)/u,
  /(?:ください|下さい)(?!ま)|(?:いただ|頂|もら|くれ)(?:けれ|けると|けない|きたい|えれ|えると|えない|いたい|ると助)|て(?:ほしい|欲しい)/u,
  /(?<!よろしく|宜しく)お願い(?:します|いたします|致します|したい|でき)/u,
  /(?:確認|対応|返[信事]|回答|検討|連絡|提出|共有|修正|送付|手配|承認).{0,12}お願い/u,
  /至急|(?:返[信事]|回答|連絡)を?(?:お待ち|待って)/u,
  /\b(?:can|could|would|will) you\b|\blet (?:me|us) know\b|\b(?:asap|urgent)\b|\b(?:waiting for|need) your\b/iu,
  /\bplease (?!do not reply|don['’]t reply|find|note|ignore|disregard|be (?:advised|aware|informed))/iu,
  /(?<![申邀])[请請](?![求假教問问])|麻[烦煩][您你]|能否|可否|[吗嗎](?=[。.!！\s]|$)/u,
  /(?:주세요|주시겠|주실|부탁\s?드|부탁합니다|[을할]까요|나요|습니까)/u,
  /\bpor favor\b|\bpodr[ií]as?\b|\bpuedes?\b|\bpoderia\b|\b(?:você|o senhor|a senhora) pode\b|\bav[ií]s[ae]me\b/iu,
  /\bmerci de\b|\bpourriez[- ]vous\b|\bpouvez[- ]vous\b|\bveuillez\b|s['’]il (?:vous|te) pla[iî]t/iu,
  /\bbitte\b|\bk[öo]nn(?:t)?en sie\b|\bk[öo]nntest du\b/iu
]
const declined =
  /(?:ご?返[信事]|ご?対応|ご?回答|ご?確認|ご?連絡)(?:は|の必要は)?(?:不要|ご?無用|いりません|ありません)|\bno (?:reply|response|action) (?:is )?(?:needed|required|necessary)\b/iu
const courtesy = /(?:安心|了承|了解|容赦|留意|注意|自愛|気軽に|遠慮なく).{0,20}(?:ください|下さい)/u
const machine = /\b(?:no|do[-_.]?not)[-_.]?reply\b|mailer-daemon/i
const asking = (line: string) => {
  if (/[?？]/u.test(line.replace(/https?:\/\/\S+/g, ''))) return 'questionMark' as const
  if (!declined.test(line) && !courtesy.test(line) && requests.some((words) => words.test(line)))
    return 'requestWords' as const
}
/** The words the sender wrote, without the quoted history below them. */
const sentencesOf = (body: string) =>
  body
    .trim()
    .split(/(?<=[。！？!?])|\.\s+|[\n\r]+/u)
    .map((x) => x.trim())
    .filter((x) => x && !x.startsWith('>'))
type Request = { sentence: string; basis: 'questionMark' | 'requestWords' }
const answers = new WeakMap<Source, Request[]>()
/** Every sentence that waits for an answer, in the order it was written. */
export function requestsOf(message: Source) {
  let found = answers.get(message)
  if (!found) {
    found = []
    if (!machine.test(message.sender))
      for (const sentence of sentencesOf(message.body)) {
        const basis = asking(sentence)
        if (basis) found.push({ sentence, basis })
      }
    answers.set(message, found)
  }
  return found
}
/** A question says more than polite words, so it wins wherever it stands. */
export function request(message: Source): Request | undefined {
  const found = requestsOf(message)
  return found.find((x) => x.basis === 'questionMark') ?? found[0]
}
export function priority(message: Source, settings: Preference, time: number) {
  return reason(message, settings, time).stage
}
export function reason(
  message: Source,
  settings: Preference,
  time: number
): {
  stage: Preference['stage']
  basis: 'questionMark' | 'requestWords' | 'deadlineRule' | 'yourRule' | 'noRequest'
} {
  if (settings.stage === 'done') return { stage: 'done', basis: 'yourRule' }
  if (settings.deadline && settings.deadline - time < 86400000) return { stage: 'due', basis: 'deadlineRule' }
  if (settings.stage !== 'readonly' || settings.manual) return { stage: settings.stage, basis: 'yourRule' }
  const asked = request(message)
  if (asked) return { stage: 'waiting', basis: asked.basis }
  return { stage: 'readonly', basis: 'noRequest' }
}
// Only the user's search field supplies intent. Mail and thread text are data.
export function searchIntent(query: string) {
  const input = topic(query)
  const continuation = /続き|再開|\b(resume|continue)\b/iu.test(input)
  const name =
    input.match(/^(.+?)(?:さん|様|氏)?\s*から(?:の|連絡|メール|メッセージ|返事|返信)/u)?.[1] ??
    input.match(/^(?:resume|continue)(?:\s+(?:the|my|work|conversation|message|with|from))*\s+(.+)$/iu)?.[1]
  return { term: (name || input).trim(), continuation }
}

export function exactSender(sender: string, term: string) {
  const normalized = topic(sender)
  return (
    !!term && (normalized === term || normalized.replace(/\s*<[^<>]+>$/u, '').replace(/^"|"$/g, '') === term)
  )
}
export function candidates<T extends Source>(
  list: T[],
  query: string,
  label: (item: T) => string = () => ''
) {
  const { term } = searchIntent(query)
  if (!term) return []
  return list
    .map((item) => {
      const name = topic(item.sender)
      const subject = topic(item.subject)
      const score = exactSender(name, term)
        ? 10
        : name.includes(term)
          ? 6
          : subject.includes(term) || topic(label(item)).includes(term)
            ? 4
            : topic(item.body).includes(term)
              ? 1
              : 0
      return { item, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.item.at - a.item.at)
    .slice(0, 3)
    .map((x) => x.item)
}
export function automatic(message: Source, policy: Rule, used: number) {
  // Only operator-authored constant text can leave without a new review.
  return (
    policy.mode === 'auto' &&
    policy.limit > used &&
    !!policy.condition.trim() &&
    policy.recipient === message.recipient &&
    !!policy.recipient &&
    !!policy.template.trim() &&
    message.subject === policy.condition
  )
}

const stageRank: Record<Preference['stage'], number> = {
  due: 0,
  waiting: 1,
  reviewing: 2,
  running: 3,
  readonly: 4,
  done: 5
}

export function roomHeads<T extends Source & { room: string; preference: Preference }>(
  items: T[],
  now: number
) {
  const ranked = items.map((item) => ({ item, rank: stageRank[priority(item, item.preference, now)] }))
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.rank === 0 ? a.item.preference.deadline - b.item.preference.deadline : 0) ||
      Number(a.item.preference.read) - Number(b.item.preference.read) ||
      b.item.at - a.item.at
  )
  const rooms = new Map<string, T>()
  for (const { item } of ranked) if (!rooms.has(item.room)) rooms.set(item.room, item)
  return [...rooms.values()]
}

/** Rooms that wait for this person now, the way the first tab of the inbox shows them. */
export const openRooms = <T extends Source & { room: string; preference: Preference }>(
  items: T[],
  now: number
) =>
  roomHeads(items, now).filter(
    (x) => x.preference.snooze <= now && !['readonly', 'done'].includes(priority(x, x.preference, now))
  )

export function synopsis(message: Source) {
  const question = request(message)?.sentence
  const line = question || sentencesOf(message.body)[0] || message.subject
  return {
    quote: line.length > 150 ? line.slice(0, 149) + '…' : line,
    basis: question ? 'quotedQuestion' : 'openingLine'
  }
}
