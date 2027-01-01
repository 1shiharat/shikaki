import fs from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { withoutPremise } from '../../core/knowledge/premise'
import type { PastSession } from '../../shared/model'
import { list, record, text, type Loose } from './claude'
import { stepOf } from './codex'

/**
 * Reads the conversations Claude Code and Codex keep on this computer. It never writes there.
 * The files grow to hundreds of megabytes, so only their ends are read.
 */
const sizes = { head: 256 * 1024, tail: 128 * 1024, talk: 24 * 1024 * 1024 }
const limits = { sessions: 300, speeches: 300, speech: 20000, title: 96, detail: 2000 }

export type PastMessage = { role: string; body: string; created: number }
type Source = { provider: 'claude' | 'codex'; id: string; file: string; size: number; time: number }

const homes = {
  claude: () => process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude'),
  codex: () => process.env.CODEX_HOME || path.join(homedir(), '.codex')
}
const entries = (dir: string) => fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])

async function claudeFiles(home = homes.claude()) {
  const root = path.join(home, 'projects')
  const folders = (await entries(root)).filter((x) => x.isDirectory())
  const files = await each(folders, async (x) => {
    const dir = path.join(root, x.name)
    // The records of subagents lie deeper and belong to the conversation that sent them.
    return (await entries(dir))
      .filter((f) => f.isFile() && /^[\w-]{8,64}\.jsonl$/.test(f.name))
      .map((f) => ({ provider: 'claude' as const, id: f.name.slice(0, -6), file: path.join(dir, f.name) }))
  })
  return files.flat()
}
async function codexFiles(home = homes.codex()) {
  const found: { provider: 'codex'; id: string; file: string }[] = []
  async function walk(dir: string, depth: number) {
    for (const x of await entries(dir)) {
      const file = path.join(dir, x.name)
      if (x.isDirectory() && depth) await walk(file, depth - 1)
      const id =
        x.isFile() && /^rollout-.*-([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.jsonl$/.exec(x.name)?.[1]
      if (id) found.push({ provider: 'codex', id, file })
    }
  }
  await walk(path.join(home, 'sessions'), 3)
  await walk(path.join(home, 'archived_sessions'), 3)
  return found
}
/** Runs a few at a time, so that the app stays responsive and few files are open. */
async function each<T, R>(items: T[], work: (item: T) => Promise<R>, width = 8) {
  const results: R[] = Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        results[i] = await work(items[i])
      }
    })
  )
  return results
}
async function sources(): Promise<Source[]> {
  const all = (await Promise.all([claudeFiles(), codexFiles()])).flat()
  const known = await each(all, async (x) => {
    const stat = await fs.promises.stat(x.file).catch(() => undefined)
    return stat?.size ? [{ ...x, size: stat.size, time: Math.round(stat.mtimeMs) }] : []
  })
  return known.flat().sort((a, b) => b.time - a.time)
}

/** Lines of one part of a file. A line cut in half is left out. */
async function lines(file: string, start: number, length: number, size: number): Promise<Loose[]> {
  const handle = await fs.promises.open(file, 'r')
  try {
    const buffer = Buffer.alloc(Math.min(length, size - start))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start)
    const rows = buffer.toString('utf8', 0, bytesRead).split('\n')
    if (start) rows.shift()
    const found: Loose[] = []
    for (const [i, row] of rows.entries()) {
      if (!row) continue
      try {
        found.push(record(JSON.parse(row)))
      } catch {
        // The last line may still be written.
        continue
      }
      // Long records are read in steps, so that answers at work are not held up.
      if (i % 2000 === 1999) await new Promise((ok) => setImmediate(ok))
    }
    return found
  } finally {
    await handle.close()
  }
}
const ends = async ({ file, size }: Source) => ({
  head: await lines(file, 0, sizes.head, size),
  tail: size > sizes.head ? await lines(file, Math.max(sizes.head, size - sizes.tail), sizes.tail, size) : []
})

/** What a person wrote, without what programs put into their name. */
export function spoken(raw: string) {
  const command = /<command-name>\s*([^<]+?)\s*<\/command-name>/.exec(raw)?.[1]
  if (command) return (command + ' ' + (/<command-args>([^<]*)</.exec(raw)?.[1] ?? '')).trim()
  const body = withoutPremise(raw)
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .trim()
  if (
    /^(?:<[\w -]+>|# AGENTS\.md instructions|Caveat: The messages below|\[Request interrupted by user)/.test(
      body
    )
  )
    return ''
  return body
}
const claudeWords = (o: Loose) => {
  const { content } = record(o.message)
  if (o.isMeta || o.isCompactSummary || o.isSidechain) return ''
  return typeof content === 'string'
    ? spoken(content)
    : list(content)
        .filter((x) => x.type === 'text')
        .map((x) => spoken(text(x.text)))
        .filter(Boolean)
        .join('\n\n')
}
const parts = (content: unknown) =>
  list(content)
    .map((x) => text(x.text))
    .filter(Boolean)
    .join('\n\n')
/** Newer records of Codex name every step. Older ones only keep what went to the model. */
function codexWords(o: Loose, whole: boolean): { role: 'user' | 'assistant'; body: string } | undefined {
  const p = record(o.payload)
  const item = record(p.item)
  if (whole) {
    if (p.type !== 'item_completed') return
    if (item.type === 'UserMessage') return { role: 'user', body: spoken(parts(item.content)) }
    if (item.type === 'AgentMessage') return { role: 'assistant', body: parts(item.content) }
    return
  }
  if (o.type !== 'response_item' || p.type !== 'message') return
  if (p.role === 'user') return { role: 'user', body: spoken(parts(p.content)) }
  if (p.role === 'assistant') return { role: 'assistant', body: parts(p.content) }
}
const isWhole = (rows: Loose[]) => rows.some((x) => record(x.payload).type === 'item_completed')
/** A title in one line. Requests written as documents begin with the mark of a heading. */
const brief = (body: string) =>
  body
    .replace(/^#+\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limits.title)

type Summary = Omit<PastSession, 'known' | 'missing'>
async function claudeSummary(x: Source): Promise<Summary | undefined> {
  const { head, tail } = await ends(x)
  const rows = [...head, ...tail]
  const place = rows.find((o) => text(o.cwd))
  if (!place) return
  const last = (type: string, key: string) => text(rows.findLast((o) => o.type === type)?.[key])
  const first = head.find((o) => o.type === 'user' && claudeWords(o))
  const title =
    last('custom-title', 'customTitle') ||
    last('ai-title', 'aiTitle') ||
    (first && claudeWords(first)) ||
    spoken(last('last-prompt', 'lastPrompt'))
  if (!title) return
  return {
    key: 'claude:' + x.id,
    provider: 'claude',
    title: brief(title),
    folder: text(place.cwd),
    branch: text(rows.findLast((o) => text(o.gitBranch))?.gitBranch) || undefined,
    updated: x.time,
    automated: text(place.entrypoint).startsWith('sdk')
  }
}
async function codexSummary(x: Source, names: Map<string, string>): Promise<Summary | undefined> {
  const { head } = await ends(x)
  const meta = record(head.find((o) => o.type === 'session_meta')?.payload)
  if (!text(meta.cwd)) return
  const whole = isWhole(head)
  const first = head.map((o) => codexWords(o, whole)).find((m) => m?.role === 'user' && m.body)
  const title = names.get(x.id) || first?.body
  if (!title) return
  return {
    key: 'codex:' + x.id,
    provider: 'codex',
    title: brief(title),
    folder: text(meta.cwd),
    branch: text(record(meta.git).branch) || undefined,
    updated: x.time,
    automated:
      meta.source === 'exec' ||
      typeof meta.source === 'object' ||
      ['automation', 'subagent'].includes(text(meta.thread_source))
  }
}
async function codexNames() {
  const file = path.join(homes.codex(), 'session_index.jsonl')
  const size = (await fs.promises.stat(file).catch(() => undefined))?.size
  const rows = size ? await lines(file, 0, 8 * 1024 * 1024, size) : []
  return new Map(rows.map((x) => [text(x.id), text(x.thread_name)]))
}

const seen = new Map<string, { stamp: string; summary: Summary | undefined }>()
/** The latest conversations, newest first, and whether there are older ones. */
export async function pastSessions(automated: boolean, skip: (key: string) => boolean = () => false) {
  const [all, names] = await Promise.all([sources(), codexNames()])
  const found: Summary[] = []
  let at = 0
  while (at < all.length && found.length < limits.sessions) {
    const part = all.slice(at, at + 60)
    at += part.length
    const read = await each(part, async (x) => {
      const key = x.provider + ':' + x.id
      if (skip(key)) return
      const stamp = x.size + ':' + x.time
      const old = seen.get(x.file)
      if (old?.stamp === stamp) return old.summary
      const summary = await (x.provider === 'claude' ? claudeSummary(x) : codexSummary(x, names)).catch(
        () => undefined
      )
      seen.set(x.file, { stamp, summary })
      return summary
    })
    for (const x of read) if (x && (automated || !x.automated)) found.push(x)
  }
  return {
    sessions: found.slice(0, limits.sessions),
    more: at < all.length || found.length > limits.sessions
  }
}

/** Steps stay readable, without the files and outputs they carried. */
function shorten(value: unknown, depth = 0): unknown {
  if (typeof value === 'string')
    return value.length > limits.detail ? value.slice(0, limits.detail) + '…' : value
  if (!value || typeof value !== 'object' || depth > 4) return value
  if (Array.isArray(value)) return value.slice(0, 50).map((x) => shorten(x, depth + 1))
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shorten(v, depth + 1)]))
}
/** The line of messages that leads to the latest one. What was taken back is left out. */
function branch(rows: Loose[]) {
  const byId = new Map(rows.flatMap((o) => (text(o.uuid) ? [[text(o.uuid), o] as const] : [])))
  let at = rows.findLast((o) => (o.type === 'user' || o.type === 'assistant') && !o.isSidechain && o.uuid)
  const way: Loose[] = []
  const visited = new Set<Loose>()
  while (at && !visited.has(at)) {
    visited.add(at)
    way.push(at)
    at = byId.get(text(at.parentUuid) || text(at.logicalParentUuid))
  }
  return way.reverse()
}
function claudeTalk(rows: Loose[]) {
  const talk: PastMessage[] = []
  const steps = new Map<string, { card: Loose; message: PastMessage }>()
  for (const o of branch(rows)) {
    const created = Date.parse(text(o.timestamp)) || 0
    const { content } = record(o.message)
    if (o.type === 'system' && o.subtype === 'compact_boundary') {
      const { pre_tokens: before, post_tokens: after } = record(o.compactMetadata)
      talk.push({ role: 'compacted', body: JSON.stringify({ state: 'done', before, after }), created })
    } else if (o.type === 'assistant')
      for (const x of list(content)) {
        if (x.type === 'text' && text(x.text).trim())
          talk.push({ role: 'assistant', body: text(x.text).slice(0, limits.speech), created })
        if (x.type !== 'tool_use') continue
        const card = {
          type: 'tool_use',
          id: x.id,
          name: x.name,
          input: shorten(x.input),
          status: 'completed'
        }
        const message = { role: 'tool', body: JSON.stringify(card), created }
        steps.set(text(x.id), { card, message })
        talk.push(message)
      }
    else if (o.type === 'user') {
      for (const x of list(content)) {
        const step = x.type === 'tool_result' && steps.get(text(x.tool_use_id))
        if (step && x.is_error) step.message.body = JSON.stringify({ ...step.card, status: 'failed' })
      }
      const body = claudeWords(o)
      if (body) talk.push({ role: 'user', body: body.slice(0, limits.speech), created })
    }
  }
  return talk
}
/** The record writes names its own way. This turns a step into what the live dialogue reports. */
function codexStep(item: Loose) {
  const type = text(item.type)
  const live = { ...item, type: type[0]?.toLowerCase() + type.slice(1) } as Loose
  if (type === 'CommandExecution') {
    const command = Array.isArray(item.command) ? item.command.map(String) : [text(item.command)]
    live.command = command.length === 3 && /^-l?c$/.test(command[1]) ? command[2] : command.join(' ')
    live.exitCode = item.exit_code
  }
  if (type === 'FileChange')
    live.changes = Object.entries(record(item.changes)).map(([file, x]) => ({
      path: file,
      kind: { type: text(record(x).type) },
      diff: text(record(x).unified_diff)
    }))
  if (type === 'SubAgentActivity' || type === 'Reasoning') return
  return stepOf(live)
}
function codexTalk(rows: Loose[]) {
  const whole = isWhole(rows)
  return rows.flatMap((o): PastMessage[] => {
    const created = Date.parse(text(o.timestamp)) || 0
    const words = codexWords(o, whole)
    if (words) return words.body ? [{ ...words, body: words.body.slice(0, limits.speech), created }] : []
    const p = record(o.payload)
    if (whole ? record(p.item).type === 'ContextCompaction' : o.type === 'compacted')
      return [{ role: 'compacted', body: '{"state":"done"}', created }]
    if (!whole || p.type !== 'item_completed') return []
    const step = codexStep(record(p.item))
    return step ? [{ role: step.kind, body: JSON.stringify(shorten(step.body)), created }] : []
  })
}
/** The last things that were said. */
function latest(talk: PastMessage[]) {
  let speeches = 0
  let from = talk.length
  while (from > 0 && speeches < limits.speeches) {
    const { role } = talk[--from]
    if (role === 'user' || role === 'assistant') speeches++
  }
  // It begins with something somebody said.
  while (from < talk.length && talk[from].role !== 'user' && talk[from].role !== 'assistant') from++
  return { messages: talk.slice(from), shortened: from > 0 }
}
async function whole(file: string) {
  const { size } = await fs.promises.stat(file)
  const start = Math.max(0, size - sizes.talk)
  return { rows: await lines(file, start, sizes.talk, size), cut: start > 0 }
}
/** The end of one conversation. */
export async function pastTalk(key: string) {
  const [provider, id] = key.split(':')
  const found = (await (provider === 'claude' ? claudeFiles() : codexFiles())).find((x) => x.id === id)
  if (!found) throw Error('Not found')
  const { rows, cut } = await whole(found.file)
  const { messages, shortened } = latest(provider === 'claude' ? claudeTalk(rows) : codexTalk(rows))
  return { messages, shortened: cut || shortened }
}

const moment = (o: Loose) => Date.parse(text(o.timestamp)) || 0
export type Record = { id: string; file: string }
/**
 * The record of one conversation, wherever the account in use keeps it. A program that went on with it in
 * another folder began a second one under the same number, so the latest counts.
 */
export async function recordOf(
  provider: 'claude' | 'codex',
  id: string,
  home?: string
): Promise<Record | undefined> {
  const all = await (provider === 'claude' ? claudeFiles(home) : codexFiles(home))
  const found = await each(
    all.filter((x) => x.id === id),
    async ({ file }) => ({ id, file, time: (await fs.promises.stat(file)).mtimeMs })
  )
  return found.sort((a, b) => b.time - a.time)[0]
}
/** When something was last written about a conversation. */
export async function lastMoment({ file }: Record) {
  const { size } = await fs.promises.stat(file)
  const rows = await lines(file, Math.max(0, size - sizes.tail), sizes.tail, size)
  const found = Math.max(0, ...rows.map(moment))
  // The end can be one long line. Then all of it is read.
  return found || Math.max(0, ...(await whole(file)).rows.map(moment))
}
/** What was said after a moment, and how much the conversation had cost by the end of it. */
export async function laterTalk(provider: 'claude' | 'codex', { file }: Record, since: number) {
  const { rows } = await whole(file)
  // Lines without a moment are notes about the conversation and nothing that was said.
  const later = rows.filter((o) => moment(o) > since)
  const { messages, shortened } = latest(provider === 'claude' ? claudeTalk(later) : codexTalk(later))
  const cost = rows.findLast((o) => o.type === 'cost-state')?.totalCostUSD
  return {
    // A command the program answered by itself was never said to anybody.
    messages: messages.filter(
      (m, i) =>
        m.role !== 'user' ||
        !/^\/\S/.test(m.body) ||
        ['assistant', 'tool', 'diff'].includes(messages[i + 1]?.role)
    ),
    shortened,
    cost: typeof cost === 'number' ? cost : undefined
  }
}
/**
 * The conversations one process of Claude Code began after another one, because the person cleared it. Each
 * line of the agent keeps the number the process began with.
 */
export async function clearedInto({ id, file }: Record, since: number): Promise<Record[]> {
  const dir = path.dirname(file)
  const near = await each(
    (await entries(dir)).filter((x) => x.isFile() && x.name.endsWith('.jsonl') && x.name !== id + '.jsonl'),
    async (x) => {
      const stat = await fs.promises.stat(path.join(dir, x.name)).catch(() => undefined)
      return stat && stat.mtimeMs >= since ? [{ file: path.join(dir, x.name), size: stat.size }] : []
    }
  )
  const found = await each(near.flat(), async ({ file, size }) => {
    const rows = await lines(file, 0, sizes.head, size)
    const mine = rows.some((o) => o.session_id === id && o.sessionId !== id)
    return mine ? [{ id: path.basename(file, '.jsonl'), file, began: moment(rows.find(moment) ?? {}) }] : []
  })
  return found.flat().sort((a, b) => a.began - b.began)
}
/** Conversations Codex began in a folder after a moment, in a screen of its own. */
export async function codexSince(root: string, since: number, home?: string): Promise<Record[]> {
  const found = await each(await codexFiles(home), async (x) => {
    const stat = await fs.promises.stat(x.file).catch(() => undefined)
    if (!stat || stat.mtimeMs < since) return []
    const meta = record(
      (await lines(x.file, 0, sizes.head, stat.size)).find((o) => o.type === 'session_meta')?.payload
    )
    return meta.cwd === root && meta.source === 'cli' && Date.parse(text(meta.timestamp)) >= since ? [x] : []
  })
  return found.flat()
}

/** What one agent of a workflow did. Claude Code keeps it beside the conversation and does not send it. */
export async function flowTalk(place: string, agent: string) {
  if (!/[\\/]subagents[\\/]workflows[\\/]wf_[\w-]+$/.test(place) || !/^[\w-]+$/.test(agent))
    throw Error('Not found')
  const file = path.join(place, 'agent-' + agent + '.jsonl')
  const stat = await fs.promises.lstat(file).catch(() => undefined)
  if (!stat?.isFile()) return []
  const start = Math.max(0, stat.size - sizes.talk)
  const rows = await lines(file, start, sizes.talk, stat.size)
  const talk = claudeTalk(rows.map((x) => ({ ...x, isSidechain: false })))
  const [first] = talk
  // The task arrives inside a frame that is meant for the agent.
  if (first?.role === 'user')
    first.body = first.body.replace(/^\[Workflow harness[\s\S]*?follows:\n/, '').replace(/^ {2}/gm, '')
  return talk.slice(-limits.speeches * 4)
}
