import type { FlowBrief, FlowChange } from '../core/work/flow'
import type { Goal, Timer } from '../core/work/goal'
import type { Access } from './catalog'
import type { Action, Request } from './ipc'

export type Thread = {
  id: number
  project: number
  root: string
  title: string
  provider: string
  model: string
  effort: string
  remote: string | null
  updated: number
  pinned: number
  archived: number
  unread: number
  /** The bot it belongs to. */
  bot?: number | null
  origin?: string | null
}
export type ThreadSummary = Pick<
  Thread,
  'id' | 'project' | 'title' | 'pinned' | 'archived' | 'unread' | 'provider' | 'model' | 'updated'
> & {
  created: number
  /** Role of the newest message. */
  last: string | null
  /** Beginning of the newest message a person would read. */
  line: string | null
  /** When the current run started. */
  since?: number
  /** Whether something runs in the background. */
  beside?: boolean
  /** It goes on in the screen of its own agent. */
  away?: boolean
}
export type ChatMessage = {
  id: number
  sid: number
  role: string
  body: string
  provider: string | null
  created: number
  usage: string | null
  /** The skills that went with a request. */
  skills?: Omit<GivenSkill, 'files'>[]
}
/** A skill that goes with a request, with the files it had when the person chose it. */
export type GivenSkill = {
  /** What it is in the library: its id there, or the digest of a release. */
  ref: string
  name: string
  version: number
  /** Handed out by an organization, where every version has a reference of its own. */
  shared?: boolean
  files: import('../core/skills/paths').SkillEntry[]
}
export type Attachment = {
  name: string
  data: string
  mime?: string
  skill?: GivenSkill
  /** The text says by itself what it is. */
  told?: boolean
  /** The request calls it by its name, so the AI has to hear which picture that is. */
  named?: boolean
}
export type AgentResult = {
  cost?: number
  remote?: string | null
  usage?: Record<string, unknown>
  failed?: boolean
}
export type Job = {
  id: number
  sid: number
  body: string
  kind: 'interval' | 'once' | 'cron'
  /** Whose routine it is, when it belongs to a bot. */
  bot?: number | null
  expr: string
  zone: string
  catchup: number
  due: number
  provider: string
  model: string
  latest?: string | null
  effort?: string | null
  paused: number
}
export type JobRun = { job: number; slot: number; state: string; attempt: number }
/** Work an agent has going beside its answer. */
export type SideTask = {
  id: string
  kind: 'command' | 'agent' | 'flow' | 'other'
  title: string
  /** The step of the conversation that started it. */
  tool: string | null
  /** The agent does not wait for it. */
  aside: boolean
  state: 'running' | 'done' | 'failed' | 'stopped'
  started: number
  ended: number | null
  summary: string | null
  output?: string | null
  tokens: number | null
  uses: number
  /** The latest step of a subagent. */
  latest: string | null
  /** How far a workflow is. */
  flow?: FlowBrief | null
}
/** Something an agent lets the person choose besides the model, such as how it answers. */
export type Trait = {
  id: string
  /** Known ones have words of their own in the app. */
  name?: string
  options: { value: string; name?: string; help?: string }[]
  /** What it does when nobody chose. */
  standard?: string
}
/** What an agent tells about itself. Efforts belong to a model, or to none for the standard one. */
export type Offer = {
  traits?: Trait[]
  models?: string[]
  /** What the agent calls its models. */
  names?: Record<string, string>
  efforts?: Record<string, string[]>
}
/** Why an agent goes on by itself: it has something to say, or it only asks, or a goal or a time makes it. */
export type Cause = 'result' | 'question' | 'goal' | `time\n${string}`
/** What happened to a goal, as the conversation keeps it. */
export type GoalNews = Partial<Goal> & {
  event: 'round' | 'done' | 'blocked' | 'limited' | 'paused' | 'cleared'
}
/** Something new about it. What is left out stays as it was. */
export type SideNote = Partial<Omit<SideTask, 'flow'>> & { id: string; flow?: FlowChange }
/** How much of what the agent can remember is in use, in tokens. The talk is the part that grows. */
export type Room = { used: number; max: number; talk?: number }
/** What a subagent said or did. The tool names the step that started it. */
export type InnerStep = { tool: string; role: 'user' | 'assistant' | 'tool'; body: string; key?: string }
/** A conversation Claude Code or Codex keeps on this computer. */
export type PastSession = {
  key: string
  provider: 'claude' | 'codex'
  title: string
  folder: string
  branch?: string
  updated: number
  /** Nobody took part in it, such as a scheduled run. */
  automated: boolean
  /** The conversation here that already continues it. */
  known?: number
  /** Its folder is not there any more. */
  missing: boolean
}
export type AgentCommand = { name: string; description: string; hint?: string }
/** Tools of Shikaki for an agent. A conversation keeps the ones it began with, so that they have a version. */
export type AgentTools = {
  version: string
  /** `late` ones may be looked up when they are needed, so that they take no room before. */
  list: { name: string; description: string; inputSchema: object; late?: boolean }[]
  /** Fails with words the agent can act on. `step` tells which step of the answer it is. */
  call: (name: string, input: unknown, step?: string) => Promise<ToolReply>
}
export type ToolReply = string | { text: string; image?: { mime: string; data: string } }
export type AgentOptions = {
  /** Goes on in a copy, because the conversation belongs to another program. */
  fork?: boolean
  env?: Record<string, string | undefined>
  limits?: (items: import('./aiAccounts').Limit[]) => void
  thread: Thread
  signal: AbortSignal
  body: string
  /** Earlier messages, for an AI that does not keep the conversation itself. */
  context: string
  /** What Shikaki keeps for the person and the folder: all of it, and what is new since it was told. */
  premise?: { whole: string; news: string }
  images: Attachment[]
  files: Attachment[]
  scheduled?: boolean
  /** Only words come back. The agent gets no tools, no project and no memory of this request. */
  wordsOnly?: string
  /**
   * Only the tools given here, and this is what it is told to be. It gets nothing of its own: no files, no
   * commands, no other servers and no memory of this request.
   */
  only?: string
  access: Access
  /** A folder of Shikaki with what was chosen for the request. Reading there needs no question. */
  given?: string
  /** Rules the person already approved for this conversation, and how to remember another one. */
  approved?: string[]
  approve?: (rules: string[]) => void
  /** Tells a running agent that the person chose another access for the conversation. */
  follow?: (change: (access: Access) => void) => void
  /** What the agent offers besides plain requests, such as skills. */
  commands?: (list: AgentCommand[]) => void
  offer?: (what: Offer) => void
  /** What the person chose among it. */
  chosen?: Record<string, string>
  /** The person approved a plan, so that planning first is over. */
  planned?: () => void
  /** Tools from outside, such as connected servers, stay off. */
  isolated?: boolean
  /** It reads something from outside: nothing it can use reaches beyond this machine. */
  sealed?: boolean
  /** What the agent can do in Shikaki itself. */
  tools?: AgentTools
  /** The agent never came for them, so it worked without. */
  unreached?: () => void
  /** Servers of tools that the person gives to every agent. */
  servers?: import('./servers').GivenServers
  /** What the conversation had cost when this request began. */
  spent?: number
  /** Tells how to continue the conversation and what it has cost, also when the request fails later. */
  known?: (state: { remote?: string; total?: number }) => void
  /** Tells what was used until now, so that it counts also when the answer never gets to its end. */
  used?: (usage: Record<string, unknown>) => void
  /** The agent may stay with this conversation. It went on by itself when nobody asked for the turn. */
  live?: { sid: number; own: boolean }
  /** What the conversation works toward. */
  goal?: Goal
  /** The agent went on by itself and can hear what the person wrote meanwhile. */
  begun?: () => void
  mcp?: boolean
  emit: (body: string, role?: string) => void
  /** The signal takes the question back when the agent no longer needs an answer. */
  ask: (kind: string, value: unknown, options?: string[], signal?: AbortSignal) => Promise<unknown>
  config: (name: string) => { url?: string; key?: string; cmd?: string; args?: string[] }
  plugin: (name: string, input: string) => Promise<string>
}
export type Events = (...args: import('./ipc').NotificationArgs) => void
export const gateCodes = [
  'ai',
  'halted',
  'login',
  'role',
  'usage',
  'package',
  'provider',
  'model',
  'cli',
  'write',
  'full',
  'plugin',
  'account',
  'rule'
] as const
/** Whether the next request would be accepted, decided by the same rules that guard the run. */
export type Gate = {
  allowed: boolean
  /** Changes are accepted, but another person has to approve the result. */
  approval: boolean
  reasons: { code: (typeof gateCodes)[number]; detail?: string }[]
}
export type TurnFile = {
  file: string
  original?: string
  code: 'A' | 'M' | 'D' | 'R' | 'T'
  added: number | null
  removed: number | null
}
export type Turn = {
  message: number
  files: TurnFile[]
  more: number
  shared: boolean
  added: number
  removed: number
}
export type RewindAction = {
  file: string
  action: 'restore' | 'create' | 'delete'
}
export type RewindPlan = {
  token: string
  files: RewindAction[]
  later: string[]
  committed: boolean
  skipped: number
}
export type Snapshot = {
  turns: Turn[]
  gate?: Gate
  pendingModel?: Pick<Thread, 'provider' | 'model' | 'effort'>
  guide?: import('./guide').Guide
  ai?: import('./aiAccounts').Accounts
  org: import('./organization/report').OrganizationState | null
  memberships: { id: string; name: string; gateway?: boolean }[]
  hasEngine?: boolean
  canDictate: boolean
  /** Whether this computer can hand the tools of Shikaki to programs that take them from a server. */
  bridged: boolean
  folderTrust?: { id: string; path: string; repositories?: string[]; accepted: boolean }
  recovered: boolean
  draft?: string
  offlineModel: string | null
  access: Access
  approved: string[]
  commands: AgentCommand[]
  traits: Trait[]
  /** What the person chose among them for this conversation. */
  chosen: Record<string, string>
  beside: SideTask[]
  room?: Room
  goal?: Goal
  timers: Timer[]
  distributionTheme?: string
  waiting: number[]
  totals: { i?: number | null; o?: number | null }
  question: { id: string; kind: string; value: unknown; options?: string[] } | null
  focus?: import('../core/work/model').Work
  unread: number
  kept?: import('./knowledge').Kept
  threads: ThreadSummary[]
  bots: import('./bots').Bot[]
  handoffs: import('./bots').Hand[]
  rooms: import('./bots').Room[]
  projects: { id: number; root: string }[]
  messages: ChatMessage[]
  providers: string[]
  queue: {
    id: number
    sid: number
    body: string
    files: string[]
    /** Which of them are skills, by their place. */
    skills: number[]
    editing: boolean
    scheduled: boolean
    /** Kept back since the person stopped the answer before it. */
    held: boolean
    /** The agent at work was told and reads it at its next step. */
    told: boolean
  }[]
  /** The setup command of a new worktree, for as long as the first request waits for it. */
  preparing?: import('../core/work/commands').Preparation
  /** The issue or pull request the conversation began with. */
  began?: import('./hub').Origin
  /** Whether something sent now reaches the answer at work instead of ending it. */
  steers: boolean
  /** Servers of tools that could not be reached for the conversation on screen. */
  unlinked?: string[]
  running: number[]
  /** The conversation on screen goes on in the screen of its own agent. */
  own?: { since: number; working: boolean; without: string[] }
  t: Thread | null
  plugins: import('./extension').Extension[]
  safe: boolean
  blocked: boolean
  disabled: string[]
  grants: { name: string; permissions: import('./extension').Permission[]; reload: boolean }[]
  installed: string[]
  models: Record<string, string[]>
  modelNames?: Record<string, Record<string, string>>
  /** What can answer right away: installed programs, and services with a key. */
  ready: string[]
  modelPicks?: Record<string, string[]>
  detectedModels?: Record<string, string[]>
  recentModels: Record<string, string[]>
  efforts: Record<string, string[]>
  configured: string[]
  detected: string[]
  terminal: string[]
  acp: string[]
  rpc: string[]
  apis: Record<string, string>
  jobs: Job[]
  runs: JobRun[]
}
export type Run = <K extends Action>(key: K, p?: Request<K>) => Promise<import('./ipc').Reply<K> | undefined>

/** Where words occur in a conversation, and who said them. Nobody named is the person. */
export type Hit = import('../core/text/find').Passage & {
  id: number
  at: number
  who: { bot?: string; ai?: string }
}
