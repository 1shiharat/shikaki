import type { ChatMessage } from '../../shared/model'

const labels = [
  'id',
  'command',
  'name',
  'type',
  'status',
  'path',
  'title',
  'aggregated_output',
  'output',
  'diff',
  'kind',
  'tool',
  'prompt',
  'patch',
  'permission',
  'state'
] as const
export type Card = Partial<Record<(typeof labels)[number], string>> & {
  agents?: { id: string; state: string; message: string }[]
  input?: unknown
  duration?: number
  items?: { completed?: boolean; text?: string; step?: string }[]
  changes?: { kind?: string; path?: string }[]
  /** The agent only said that it used some tool, without what it did. */
  blank?: boolean
}
const known = new WeakMap<ChatMessage, Card>()
/** Every agent reports its work in its own shape. This reads the parts they share. */
export function decode(m: ChatMessage): Card {
  let card = known.get(m)
  if (!card) known.set(m, (card = parse(m.body)))
  return card
}
function parse(body: string): Card {
  let source: Record<string, unknown>
  try {
    source = JSON.parse(body)
  } catch {
    return {}
  }
  if (!source || typeof source !== 'object') return {}
  const card: Card = {}
  for (const key of labels) {
    const value = source[key]
    if (value != null) card[key] = typeof value === 'string' ? value : JSON.stringify(value)
  }
  const time = source.duration ?? source.duration_ms
  if (typeof time === 'number') card.duration = time
  if (Array.isArray(source.items)) card.items = source.items.filter(Boolean)
  if (Array.isArray(source.changes)) card.changes = source.changes.filter(Boolean)
  card.input = source.input
  if (source.agents_states && typeof source.agents_states === 'object')
    card.agents = Object.entries(source.agents_states).map(([id, state]) => {
      const info = state as { status?: unknown; message?: unknown } | null
      return {
        id,
        state: typeof info?.status === 'string' ? info.status : 'unknown',
        message: typeof info?.message === 'string' ? info.message : ''
      }
    })
  card.name ||= card.title || card.tool
  if (isThought(card)) {
    const text = source.thinking ?? source.text ?? source.summary
    if (typeof text === 'string' && text.trim()) card.output = text.trim()
    card.blank = !card.output
  } else
    card.blank =
      card.type === 'tool_call' && Object.keys(source).every((key) => ['id', 'type', 'tool'].includes(key))
  return card
}
const isThought = (card: Card) => ['thinking', 'redacted_thinking', 'reasoning'].includes(card.type || '')
export const isAgent = (card: Card) =>
  card.type === 'collab_tool_call' ||
  card.kind === 'agent' ||
  card.kind === 'subagent' ||
  ['Task', 'Agent', 'spawn_agent'].includes(card.name || '')
/** What a review found is for the person to read, not a step on the way. */
export const isReport = (card: Card) => card.name === 'ReportFindings'
export const isRunning = (card: Card) => card.status === 'running' || card.status === 'in_progress'
export const isFailed = (card: Card) => ['failed', 'error', 'cancelled'].includes(card.status || '')

export type StepKind = 'think' | 'command' | 'read' | 'edit' | 'search' | 'web' | 'ask' | OwnTool | 'tool'
/** What a bot did with the tools of Shikaki. */
type OwnTool = 'tidy' | 'remember' | 'forget' | 'role' | 'routine' | 'item' | 'hand' | 'look' | 'use'
const ownTools: Record<string, OwnTool | 'read'> = {
  remember: 'remember',
  forget: 'forget',
  tidy_memory: 'tidy',
  read_skill: 'read',
  write_role: 'role',
  suggest_routine: 'routine',
  track: 'item',
  suggest_work: 'item',
  ask_bot: 'hand',
  browser_pages: 'look',
  browser_open: 'look',
  browser_go: 'look',
  browser_read: 'look',
  browser_scroll: 'look',
  browser_wait: 'look',
  browser_picture: 'look',
  browser_console: 'look',
  browser_press: 'use',
  browser_fill: 'use',
  browser_key: 'use',
  browser_attach: 'use'
}
const names: Record<string, StepKind> = {
  bash: 'command',
  shell: 'command',
  execute: 'command',
  read: 'read',
  notebookread: 'read',
  edit: 'edit',
  multiedit: 'edit',
  write: 'edit',
  notebookedit: 'edit',
  delete: 'edit',
  move: 'edit',
  grep: 'search',
  glob: 'search',
  ls: 'search',
  search: 'search',
  webfetch: 'web',
  websearch: 'web',
  web_search: 'web',
  fetch: 'web',
  askuserquestion: 'ask'
}
const field = (input: unknown, ...keys: string[]) => {
  if (!input || typeof input !== 'object') return ''
  const values = input as Record<string, unknown>
  for (const key of keys) if (typeof values[key] === 'string' && values[key]) return values[key]
  return ''
}
/** The files an agent gave to a page. */
const given = (input: unknown) => {
  const files = input && typeof input === 'object' && 'files' in input ? input.files : undefined
  return Array.isArray(files) ? files.filter((x) => typeof x === 'string').join(', ') : ''
}
const own = (key: string) => (Object.hasOwn(names, key) ? names[key] : undefined)
/** What one step did, short enough for a single line. */
export function describe(card: Card, root = ''): { kind: StepKind; text: string } {
  const base = root.replace(/[\\/]+$/, '')
  const near = (value: string) =>
    base ? value.replaceAll(base + '/', '').replaceAll(base + '\\', '') : value
  if (isThought(card)) return { kind: 'think', text: (card.output || '').split('\n')[0].slice(0, 300) }
  const command = card.command || field(card.input, 'command', 'cmd')
  const asked = (card.input as { questions?: { question?: unknown }[] } | undefined)?.questions
  if (card.name === 'AskUserQuestion' && Array.isArray(asked))
    return {
      kind: 'ask',
      text: asked
        .map((x) => x?.question)
        .filter((x) => typeof x === 'string')
        .join(' / ')
        .slice(0, 300)
    }
  const [, server, tool] = /^mcp__(.+?)__(.+)$/.exec(card.name || '') ?? []
  if (server === 'shikaki' && Object.hasOwn(ownTools, tool))
    return {
      kind: ownTools[tool],
      text: (
        field(card.input, 'text', 'name', 'title', 'bot', 'what', 'url', 'key', 'find') || given(card.input)
      )
        .split('\n')[0]
        .slice(0, 300)
    }
  if (server) return { kind: 'tool', text: tool + ' · ' + server }
  const kind =
    own((card.name || '').toLowerCase()) ||
    own((card.kind || '').toLowerCase()) ||
    own((card.type || '').toLowerCase()) ||
    (command ? 'command' : 'tool')
  if (command) {
    // Agents wrap every command in a login shell. The person only cares about the inner part.
    const inner = /^(?:\/\S+\/)?(?:ba|z|da)?sh -l?c (['"]?)([\s\S]*)\1$/.exec(command.trim())
    return {
      kind,
      text: near((inner?.[2] || command).trim())
        .split('\n')[0]
        .slice(0, 300)
    }
  }
  const text =
    (kind === 'search' && field(card.input, 'pattern', 'query')) ||
    card.path ||
    field(
      card.input,
      'file_path',
      'path',
      'notebook_path',
      'pattern',
      'query',
      'url',
      'description',
      'skill'
    ) ||
    (card.title !== card.name ? card.title : '') ||
    ''
  return { kind, text: near(text).split('\n')[0].slice(0, 300) }
}
export function outputOf(card: Card, body: string) {
  return (
    card.aggregated_output ||
    card.output ||
    (card.input ? JSON.stringify(card.input, null, 2) : '') ||
    (card.status ? '' : body)
  )
}
/** Where a turn begins: with a request, or with the agent going on by itself. */
export const isStart = (m: ChatMessage) => ['user', 'woke', 'cause', 'handed'].includes(m.role)
/** Files changed since the latest request, newest last and without repeats. */
export function editedFiles(messages: ChatMessage[], root: string) {
  const from = messages.findLastIndex(isStart)
  const files = new Set<string>()
  const base = root.replace(/[\\/]+$/, '')
  const add = (file?: string) => {
    if (!file) return
    const inside = base && file.startsWith(base) && (file[base.length] === '/' || file[base.length] === '\\')
    const path = inside ? file.slice(base.length).replace(/^[\\/]+/, '') : file
    if (!path || /^([\\/]|[a-z]:)/i.test(path)) return
    files.delete(path)
    files.add(path)
  }
  for (const m of messages.slice(from + 1)) {
    if (m.role !== 'diff' && m.role !== 'tool') continue
    const card = decode(m)
    if (m.role === 'diff') {
      add(card.path)
      for (const change of card.changes || []) add(change.path)
    } else if (describe(card).kind === 'edit' && !isFailed(card))
      add(field(card.input, 'file_path', 'path', 'notebook_path') || card.path)
  }
  return [...files]
}
/** The step an agent is on right now. */
export function currentStep(messages: ChatMessage[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (isStart(m)) return
    if (m.role === 'assistant') return { kind: 'writing' as const, text: '' }
    if (m.role === 'compacted' && decode(m).state === 'running') return { kind: 'shorten' as const, text: '' }
    if (m.role === 'tool') return describe(decode(m))
  }
}
export type Block =
  | { type: 'day'; key: string; time: number }
  | { type: 'message'; key: string; message: ChatMessage }
  | { type: 'steps'; key: string; items: ChatMessage[] }
const pause = 30 * 60_000
/**
 * Join neighbouring steps, and mark a new day or a long pause. Work of its own stands apart.
 * A step that took long is no pause.
 */
export function arrange(messages: ChatMessage[], apart?: ReadonlyMap<string, unknown>) {
  const out: Block[] = []
  let day = ''
  let before = 0
  for (const message of messages) {
    const date = new Date(message.created).toDateString()
    if (date !== day || (message.role !== 'tool' && message.created - before >= pause))
      out.push({ type: 'day', key: 'day' + message.id, time: message.created })
    day = date
    before = message.created
    const last = out.at(-1)
    // Some agents send the fact that they thought or used a tool, without a word about it.
    if (message.role === 'tool' && decode(message).blank) continue
    // An agent may first say what went wrong and then fail with the same words.
    if (
      message.role === 'failed' &&
      last?.type === 'message' &&
      last.message.role === 'assistant' &&
      last.message.body.trim() === message.body.trim()
    )
      out.pop()
    const own = isAgent(decode(message)) || isReport(decode(message)) || apart?.has(decode(message).id ?? '')
    if (message.role === 'tool' && !own) {
      if (last?.type === 'steps') last.items.push(message)
      else out.push({ type: 'steps', key: 'm' + message.id, items: [message] })
    } else out.push({ type: 'message', key: 'm' + message.id, message })
  }
  return out
}

export type Trouble = 'login' | 'limit' | 'network' | 'missing'
const troubles: [Trouble, RegExp][] = [
  [
    'login',
    /not logged in|not authenticated|please run \/login|(?:codex|claude|gemini|opencode)(?: auth)? login|invalid api key|authentication_error|(?:http|status|code|error)[ :]*401\b/i
  ],
  [
    'limit',
    /(?:usage|weekly|session|rate|5-hour) limit|insufficient_quota|quota exceeded|rate_limit|too many requests|(?:http|status|code|error)[ :]*429\b/i
  ],
  ['network', /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|network error/i],
  ['missing', /\bENOENT\b|command not found|executable not found/i]
]
/** What kind of trouble stopped the agent, as far as its words tell. */
export const troubleOf = (body: string) => troubles.find(([, words]) => words.test(body))?.[0]

/** Whether the agent only described a change because it was not allowed to make it. */
export function wasHeldBack(messages: ChatMessage[]) {
  const last = messages.at(-1)
  if (last?.role !== 'assistant') return false
  const turn = messages.slice(messages.findLastIndex(isStart) + 1)
  return (
    turn.some((m) => m.role === 'tool' && decode(m).name === 'ExitPlanMode') ||
    /^```(?:diff|patch)\b/m.test(last.body) ||
    /plan mode|read-only|プランモード|読み取り専用/i.test(last.body)
  )
}
