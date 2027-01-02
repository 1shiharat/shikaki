import { presence } from './presence'
import { validModel } from './modelChoices'
import { updateAction, type UpdateState } from './updates'
import { loginCommand, type LoginReply } from './organization/login'
import { guideMode, tutorial } from './guide'
import { accountAction, cliProvider, kinds } from './aiAccounts'
import { theme } from './theme'
import { rules, type Layer, type decide } from '../core/policy/rules'
import { operationCommand, operations } from './organization/operations'
import { query, statistics } from './organization/statistics'
import { libraryCommand, type LibraryState } from './playbooks/actions'
import { skillCommand, skillRef, type SkillReply } from './skills'
import { limits as skillLimits } from '../core/skills/paths'
import { inboxCommand, type Inbox } from './integrations/inbox'
import {
  appQuery,
  type PublicApplication,
  presetRequest,
  type Preset,
  connector,
  type Account
} from './integrations/catalog'
import { googleCommand, type GoogleState } from './integrations/google'
import { artifact, packet, exchange, type SharedWork, type DocumentVersion } from '../core/work/handoff'
import { trace, type TraceResult } from '../core/provenance/trace'
import { edit, type Work } from '../core/work/model'
import type { Flow } from '../core/work/flow'
import { hubLists, type HubAnswer, type HubDetail } from './hub'
import {
  commandKinds,
  commands as registered,
  ownPane,
  type CommandKind,
  type Commands
} from '../core/work/commands'
import { directoryCommand, type DirectoryResult } from './organization/directory'
import { invitationCommand, type InvitationReply } from './organization/invitation'
import { foundingCommand, type FoundingState } from './organization/supabase'
import { memoryCommand, placeCommand } from './knowledge'
import { botCommand, type BotReply } from './bots'
import {
  belongings,
  downloadActions,
  pageLimit,
  powers,
  type Brought,
  type Download,
  type FoundBrowser,
  type LoginBook,
  type Mark,
  type PageAsk,
  type LookAt,
  type PageAt,
  type PageMenu,
  type PageShot,
  type PageState,
  type SitePowers,
  type Visit
} from './browser'
import { mostFiles, mostWaiting } from './attachments'
import { noteRoom, type NoteParcel } from './notes'
import { most as mostNotes } from '../core/notes/shape'
import { lookCommand, type Looked } from '../core/looks/edits'
import { gatherCommand, type CloneState, type Gathered } from './gather'
import { treeMark } from './worktree'
import { lineNote, noteBody, threadId } from './reviews'
import type { FileCommit, LineOrigin } from './review'
import { serverName, serverPlan } from '../core/agents/servers'
import { feedCommand, type FeedReply } from './integrations/mcp'
import { talkCommand, type Talk } from './integrations/talk'
import type { ProgramVersion, SeenServer, ServerRow, ToolSources } from './servers'
import { engines, openable } from '../core/browser/address'
import type { Place } from '../core/browser/suggest'
import { z } from 'zod'
import { accesses, commands } from './catalog'
import { apis } from './apis'
const modelPicks = z
  .array(z.string().trim().refine(validModel))
  .max(500)
  .transform((ids) => [...new Set(ids)])
const custom = ['ACP', 'MCP']
/** The commit that was shown, so that nothing is said about another one. */
const head = z.string().regex(/^[a-f0-9]{40,64}$/)
/** Files and skills of one request. */
const mostSent = mostFiles + skillLimits.chosen
const id = z.number().int().positive(),
  sid = z.object({ sid: id }),
  empty = z.object({})
const operation = z.enum(['count', 'sort', 'uppercase', 'json'])
export const capabilities = ['panel', 'command', 'tool', 'provider', 'theme', 'schedule'] as const
export const contribution = z.enum(capabilities)
const plugin = z
  .object({
    apiVersion: z.literal(1).optional(),
    name: z.string().regex(/^[\w -]{1,50}$/),
    permissions: z
      .array(contribution)
      .min(1)
      .refine((xs) => new Set(xs).size === xs.length),
    panel: z.string().max(5000).optional(),
    command: z.string().max(5000).optional(),
    tool: operation.optional(),
    provider: z
      .union([
        operation,
        z
          .object({
            connection: z.enum(['Ollama', 'LM Studio', 'OpenAI compatible']),
            model: z.string().trim().min(1).max(120)
          })
          .strict()
      ])
      .optional(),
    schedule: z
      .object({
        kind: z.enum(['cron', 'interval']),
        expr: z.string().min(1).max(100),
        zone: z.string().min(1).max(100),
        body: z.string().trim().min(1).max(10000)
      })
      .strict()
      .optional(),
    theme: theme.optional()
  })
  .strict()
  .refine((p) => capabilities.every((k) => p.permissions.some((x) => x === k) === !!p[k as keyof typeof p]))
const str = z.string().max(4000),
  optional = str.default('')
const connection = z.object({
  kind: z.enum(['PostgreSQL', 'Supabase', 'Gateway']),
  url: str.min(1),
  key: optional,
  email: optional,
  password: optional,
  bootstrap: optional,
  invite: optional,
  person: optional,
  name: optional,
  team: optional,
  admin: optional
})
const price = z.number().min(0).max(1e8)
const policy = z
  .object({
    providers: z.array(str),
    models: z.array(str),
    budget: price,
    warning: price,
    days: z.number().int().min(1).max(3650),
    content: z.boolean(),
    accountKinds: z.array(z.enum(kinds)).optional(),
    plugins: z.boolean(),
    schedule: z.boolean(),
    prices: z.record(str, z.tuple([price, price])),
    instructions: optional,
    skills: optional,
    pluginsUrl: optional,
    themeUrl: optional
  })
  .strict()
const spokenLanguage = z.enum(['ja', 'en', 'de', 'zh-CN', 'zh-TW', 'ko', 'es', 'pt-BR', 'fr'])
const base = sid,
  text = z.string().max(2048)
const webAddress = z.string().max(8192).refine(openable)
/** One page of the browser. */
const paperId = z.number().int().min(1).max(1e9)
const pageId = z.number().int().min(0).max(pageLimit)
const web = base.extend({ page: pageId.default(0) })
/** A page or a file whose look is being changed. */
const looksAt = z.strictObject({
  sid: id,
  page: pageId.optional(),
  paper: paperId.optional()
})
const loopback = (url: string) => {
  try {
    const u = new URL(url)
    return (
      ['http:', 'https:'].includes(u.protocol) &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) &&
      !u.username &&
      !u.password
    )
  } catch {
    return false
  }
}
const branch = z
  .string()
  .regex(/^[a-zA-Z0-9_][\w./-]{0,120}$/)
  .refine((x) => !x.includes('..'))
const choice = z.object({
  provider: z.string().max(100),
  model: z.string().max(200),
  effort: z.string().regex(/^[a-z]*$/)
})
const tid = base.extend({ pane: z.number().int().min(0).max(ownPane) })
const pastKey = z.string().regex(/^(?:claude|codex):[\w-]{8,64}$/)
const treePath = z.string().min(1).max(4096)
const file = base.extend({ file: text })

export { theme, operation, plugin, policy, loopback }
export const inputs = {
  guide: z.object({ mode: guideMode }),
  sample: empty,
  tutorial,
  acceptGuide: z.object({ sid: id, revision: z.number().int().nonnegative() }),
  aiAccount: accountAction,
  checkAI: z.object({
    provider: cliProvider,
    id: z.union([z.string().uuid(), z.literal('default')])
  }),
  operations: z.object({ command: operationCommand }),
  statistics: query,
  allocate: z.object({
    unit: z.string().uuid(),
    budget: price.positive(),
    warning: price,
    stop: z.boolean()
  }),
  privacy: z.object({ minimum: z.number().int().min(1).max(100) }),
  library: sid.extend({ command: libraryCommand }),
  skills: skillCommand,
  simulate: sid.extend({
    provider: str,
    model: str,
    write: z.boolean(),
    tool: str.optional(),
    preview: z.string().max(65536),
    save: z.boolean()
  }),
  scopeRules: z.object({ unit: z.string().max(36), rules, apply: z.boolean() }),
  inbox: z.object({ command: inboxCommand }),
  connectorApp: appQuery,
  preset: presetRequest,
  connectors: z.object({ command: connector }),
  googleClient: z.object({ command: googleCommand }),
  feeds: z.object({ command: feedCommand }),
  linkTalk: z.object({ command: talkCommand }),
  provenance: sid.extend({ trace }),
  /** The draft is the same work in words, written by the person's own app. */
  transfer: sid.extend({ packet, draft: z.string().max(24000).optional() }),
  exchange: z.object({ command: exchange }),
  artifacts: sid.extend({
    receipt: z.string().uuid().optional(),
    id: z.string().uuid().optional(),
    version: z.number().int().positive().optional(),
    save: artifact.optional()
  }),
  workItem: sid,
  brief: sid.extend({ write: z.boolean() }),
  reviseWork: sid.extend({ revision: z.number().int().nonnegative(), action: edit }),
  importJson: z.object({
    kind: z.enum(['theme', 'plugin']),
    sample: z.enum(['Review', 'Count', 'Daily']).optional()
  }),
  exportTheme: z.object({ theme }),
  reread: z.object({ name: z.string().max(50) }),
  withdraw: z.object({ name: z.string().max(50), permission: contribution }),
  reject: empty,
  enable: z.object({ name: z.string().max(50), enabled: z.boolean() }),
  approve: z.object({ name: z.string() }),
  remove: z.object({ name: z.string() }),
  transform: z.object({ name: z.string(), input: z.string().max(200000) }),
  update: updateAction,
  schedule: z.object({
    sid: id,
    body: z.string().trim().min(1).max(100000),
    kind: z.enum(['once', 'cron', 'interval']),
    expr: z.string().max(100),
    zone: z.string().max(100),
    catchup: z.boolean()
  }),
  due: z.object({
    kind: z.enum(['cron', 'once', 'interval']),
    expr: z.string().max(100),
    zone: z.string().max(100)
  }),
  jobControl: base.extend({ id, mode: z.enum(['pause', 'resume', 'now']) }),
  unschedule: z.object({ id }),
  copy: z.object({ code: z.string().max(2000000) }),
  /** Shows a notification of the system. Choosing it opens the conversation. */
  notify: sid.extend({ title: z.string().max(100), message: z.string().max(200) }),
  answer: sid.extend({
    id: z.string().uuid(),
    value: z.union([z.number().int(), z.string().max(4000), z.null()])
  }),
  voice: z.object({
    lang: spokenLanguage,
    stop: z.boolean()
  }),
  /** A spoken conversation. While an answer is read aloud nothing is heard, so that it does not hear itself. */
  talk: z.discriminatedUnion('act', [
    z.strictObject({ act: z.literal('start'), sid: id, lang: spokenLanguage }),
    z.strictObject({ act: z.literal('ears'), sid: id, ears: z.enum(['on', 'hold', 'off']) }),
    z.strictObject({ act: z.literal('end'), sid: id })
  ]),
  reloadView: empty,
  installModel: z.strictObject({ source: z.enum(['import', 'download']), confirmed: z.literal(true) }),
  mobile: z.object({
    mode: z.enum(['get', 'on', 'pair', 'off', 'revoke']),
    value: z.string().max(80).optional()
  }),
  folder: empty,
  trustFolder: sid.extend({ identity: z.string().regex(/^[a-f0-9]{64}$/) }),
  draft: base.extend({ body: z.string().max(1000000) }),
  state: z.object({ sid: id.optional() }),
  tidy: z.strictObject({
    sids: z.array(id).min(1).max(500),
    act: z.enum(['archive', 'restore', 'unread', 'remove'])
  }),
  gather: z.strictObject({ command: gatherCommand }),
  /** What the person says about a folder they work in. */
  markTree: z.strictObject({ project: id, mark: treeMark }),
  organize: sid.extend({
    title: z.string().trim().min(1).max(160).optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional()
  }),
  checkouts: z.object({ cached: z.boolean().optional() }),
  treeOptions: z.object({ project: id }),
  commits: z.object({ project: id }),
  startTree: z.object({
    project: id,
    branch,
    base: branch,
    prompt: z.string().max(200000).optional(),
    access: z.enum(accesses),
    /** Run the setup command before the first request. */
    prepare: z.boolean().optional(),
    /** The issue it is about. */
    issue: z
      .object({ number: id, title: z.string().max(300), url: z.url({ protocol: /^https$/ }).max(2000) })
      .optional(),
    agents: z.array(choice).min(1).max(4)
  }),
  openTree: z.object({ project: id, path: treePath }),
  treeReview: z.object({ project: id }),
  hub: z.object({ project: id, list: z.enum(hubLists) }),
  hubItem: z.object({ project: id, kind: z.enum(['issue', 'pull']), number: id }),
  openPull: z.object({
    project: id,
    number: id,
    /** The commit that was shown. */
    sha: z.string().regex(/^[a-f0-9]{40,64}$/),
    draft: z.string().max(20000).optional()
  }),
  commands: z.object({ project: id }),
  saveCommands: z.object({ project: id, commands: registered }),
  prepare: sid.extend({ action: z.enum(['again', 'skip']) }),
  treeRemove: z.object({ project: id, token: z.string().uuid(), discard: z.boolean() }),
  select: sid,
  create: z.object({ project: id, provider: z.string().max(100).optional() }),
  access: sid.extend({ access: z.enum(accesses) }),
  forget: sid,
  sideTask: sid.extend({ id: z.string().min(1).max(100), action: z.enum(['stop', 'output']) }),
  goal: sid.extend({
    act: z.enum(['set', 'pause', 'resume', 'clear']),
    text: z.string().max(4000).optional(),
    budget: z.number().int().min(1000).max(1e9).nullish()
  }),
  /** The words ask the agent, for when it is the only one who can do it. */
  /** An empty value goes back to what the agent does by itself. */
  trait: sid.extend({ id: z.string().min(1).max(100), value: z.string().max(200) }),
  endTimer: sid.extend({ id: z.string().min(1).max(100), body: z.string().min(1).max(2000) }),
  sideFlow: sid.extend({ id: z.string().min(1).max(100) }),
  /** The record of one agent of a workflow. */
  flowAgent: sid.extend({ id: z.string().min(1).max(100), index: z.number().int().min(0).max(100000) }),
  /** Puts the script of a workflow into the folder, so that it can be started by its name. */
  keepFlow: sid.extend({ id: z.string().min(1).max(100) }),
  pastSessions: z.object({ automated: z.boolean() }),
  pastTalk: z.object({ key: pastKey }),
  bots: z.object({ command: botCommand }),
  /** A folder has a place where things are kept, and so has a bot. */
  place: z.object({ project: id.optional(), bot: id.optional(), command: placeCommand }),
  placeText: z.object({ project: id.optional(), bot: id.optional(), id }),
  memory: z.object({ command: memoryCommand }),
  memoryDrafts: z.object({ text: z.string().max(200000) }),
  collect: sid,
  takeOver: z.object({ keys: z.array(pastKey).min(1).max(300), place: id.optional() }),
  innerSteps: sid.extend({ tool: z.string().min(1).max(200) }),
  provider: sid.extend(choice.shape),
  stop: sid,
  companyLogin: z.object({ command: loginCommand }),
  connect: connection.extend({ action: z.enum(['check', 'migrate', 'register']) }),
  /** Makes the database of an organization at Supabase, step by step. */
  founding: z.object({ command: foundingCommand }),
  /** What a link for joining leads to, and joining it. */
  invitation: z.object({ command: invitationCommand }),
  /** The link for joining that opened the app. It is kept until the page that shows it `taken` it. */
  openedLink: z.object({ taken: z.string().max(10000).optional() }),
  /** Where others reach the Gateway that this computer calls by an address of its own. */
  linkAddress: z.object({
    url: z.string().max(1024),
    codes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(200)
  }),
  disconnect: z.object({}),
  consent: z.object({ enabled: z.boolean() }),
  outcome: sid.extend({
    id: z.string().uuid(),
    value: z.enum(['coding', 'testing', 'reviewing', 'learning', 'none'])
  }),
  directory: z.object({ command: directoryCommand }),
  membership: z.object({ id: z.string().uuid().nullable() }),
  report: z.object({}),
  invite: z.object({ person: str.min(1), team: str, access: z.enum(['member', 'viewer', 'admin']) }),
  revoke: z.object({ id: z.string().uuid() }),
  /** Takes an invitation back that nobody has used yet. */
  withdrawInvite: z.object({ id: z.string().uuid() }),
  policy: z.object({ policy }),
  purge: z.object({}),
  csv: z.object({ rows: z.array(z.record(str, z.union([str, z.number(), z.null()]))).max(100000) }),
  cliModels: z.object({ provider: z.enum(Object.keys(commands)), models: modelPicks }),
  clearKey: z.object({ provider: z.enum(Object.keys(apis)) }),
  configure: z.object({
    provider: z.enum(Object.keys(apis)),
    url: z.string().max(2000),
    key: z.string().max(12000),
    models: modelPicks
  }),
  rpc: z.object({ provider: z.enum(custom), args: z.array(z.string().max(500)).max(30) }),
  probe: z.object({ provider: z.enum(Object.keys(commands)) }),
  listModels: z.object({ provider: z.enum(Object.keys(commands)) }),
  /** Servers of tools that every agent gets. */
  servers: empty,
  addServers: z.object({
    servers: z
      .array(z.strictObject({ name: serverName, plan: serverPlan }))
      .min(1)
      .max(60)
  }),
  serverPlan: z.object({ name: serverName }),
  editServer: z.object({ name: serverName, to: serverName, plan: serverPlan }),
  switchServer: z.object({ name: serverName, on: z.boolean() }),
  dropServer: z.object({ name: serverName }),
  seenServers: z.object({ sid: id.optional() }),
  takeServers: z.object({
    sid: id.optional(),
    servers: z
      .array(z.strictObject({ name: serverName, file: z.string().max(4096) }))
      .min(1)
      .max(60)
  }),
  /** What the agent of a conversation can reach, and one more try to reach it. */
  toolSources: sid,
  relink: sid.extend({ name: z.string().min(1).max(200) }),
  programVersion: z.object({ provider: z.enum(['claude', 'codex']) }),
  updateProgram: z.object({ provider: z.enum(['claude', 'codex']) }),
  /** An update is about to stop what runs. The words begin it again afterwards. */
  park: z.object({ body: z.string().trim().min(1).max(2000) }),
  list: file,
  image: file,
  fileStamp: file,
  read: file,
  fullPath: file,
  /** The words of a document that other programs write. */
  reading: file,
  showFile: file,
  /** A file that may start something is only opened by someone who knows. */
  openOutside: file.extend({ sure: z.boolean().optional() }),
  /** Without a file it is something that only exists here. Without a text the file goes as it is. */
  saveCopy: base.extend({
    file: file.shape.file.optional(),
    name: z.string().min(1).max(200).optional(),
    body: z.string().max(5000000).optional()
  }),
  newNote: base.extend({
    file: z
      .string()
      .max(120)
      .regex(/^[\p{L}\p{N}_ -]+\.(?:md|canvas)$/iu)
  }),
  /** A picture that was pasted or dropped onto a canvas becomes a file next to it. */
  keepPicture: file.extend({
    data: z
      .string()
      .max(11000000)
      .regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/)
  }),
  trash: file.extend({ original: z.string().max(2000000) }),
  fileHistory: base.extend({ direction: z.enum(['undo', 'redo', 'read']) }),
  save: file.extend({ body: z.string().max(2000000), original: z.string().max(2000000) }),
  changes: base,
  patch: file.extend({
    staged: z.boolean(),
    untracked: z.boolean().optional(),
    /** Leaves out what only moved or changed its spaces. Such a patch is for reading, not for staging. */
    calm: z.boolean().optional(),
    /** With every line of the file, so that what is between the changes can be read. */
    whole: z.boolean().optional()
  }),
  turnPatch: base.extend({ message: id, file: z.string().min(1).max(2048).optional() }),
  rewindPlan: base.extend({ message: id }),
  rewind: base.extend({ token: z.string().uuid() }),
  undoRewind: base.extend({ token: z.string().uuid() }),
  stage: base.extend({
    file: text.optional(),
    staged: z.boolean(),
    line: id.optional(),
    hunk: id.optional(),
    version: z.string().max(64).optional()
  }),
  discard: file.extend({ version: z.string().max(64).optional() }),
  sync: base.extend({ action: z.enum(['fetch', 'pull', 'push']) }),
  changePR: base.extend({
    number: id,
    action: z.enum(['merge', 'ready', 'close', 'reopen', 'rerun']),
    method: z.enum(['squash', 'merge', 'rebase']).optional(),
    head: z
      .string()
      .regex(/^[a-f0-9]{40,64}$/)
      .optional()
  }),
  resolve: file.extend({ side: z.enum(['ours', 'theirs']) }),
  comparison: base.extend({
    ref: branch,
    commit: z.boolean(),
    calm: z.boolean().optional(),
    /** Only this file, with every line of it. */
    whole: z.string().min(1).max(2048).optional()
  }),
  /** Puts a change into words, or two sides of a conflict together. */
  gitWords: base.extend({
    about: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('commit'), staged: z.boolean(), language: z.string().max(40) }),
      z.strictObject({ kind: z.literal('pull'), base: branch, language: z.string().max(40) }),
      z.strictObject({
        kind: z.literal('conflict'),
        file: z.string().min(1).max(2048),
        ours: z.string().max(20000),
        theirs: z.string().max(20000),
        base: z.string().max(20000).optional(),
        before: z.string().max(4000),
        after: z.string().max(4000),
        language: z.string().max(40)
      })
    ])
  }),
  fileStory: file.extend({ skip: z.number().int().min(0).max(100000) }),
  storyPatch: file.extend({ hash: z.string().regex(/^[a-f0-9]{7,64}$/), calm: z.boolean().optional() }),
  lineStory: file.extend({ from: id, to: id, body: z.string().max(2000000).optional() }),
  prTalk: base.extend({ number: id }),
  answerThread: base.extend({ number: id, head, thread: z.string().regex(threadId), body: noteBody }),
  settleThread: base.extend({
    number: id,
    head,
    thread: z.string().regex(threadId),
    resolved: z.boolean()
  }),
  sendNotes: base.extend({
    number: id,
    head,
    notes: z.array(lineNote).min(1).max(100),
    body: z.string().trim().max(20000)
  }),
  failedLog: base.extend({ url: z.string().max(2000) }),
  prDiff: base.extend({ number: id }),
  openPR: base.extend({
    title: z.string().trim().min(1).max(200),
    body: z.string().max(20000),
    base: branch,
    draft: z.boolean()
  }),
  reviewPR: base.extend({ number: id, body: z.string().trim().min(1).max(20000) }),
  git: base,
  commit: base.extend({ staged: z.boolean().optional(), message: z.string().trim().min(1).max(4000) }),
  branch: base.extend({ branch, create: z.boolean() }),
  pr: base.extend({ number: id.optional() }),
  ports: z.strictObject({ sid: id }),
  /** Tells whenever files in the folder of a conversation change, for one conversation at a time. */
  followFiles: z.strictObject({ sid: id, on: z.boolean() }),
  browse: web,
  findPage: web.extend({ query: z.string().max(300), forward: z.boolean(), next: z.boolean() }),
  navigate: web.extend({
    action: z.enum([
      'back',
      'forward',
      'reload',
      'refreshAll',
      'stop',
      'capture',
      'zoomIn',
      'zoomOut',
      'zoomReset',
      'print',
      'savePdf',
      'devtools',
      'mute'
    ]),
    /** Which of the pages side by side is captured. */
    frame: z.number().int().min(0).max(2).optional()
  }),
  preview: web.extend({
    url: webAddress,
    /** Typed by the person, who goes on in the page. */
    focus: z.boolean().optional(),
    /** The tab belongs to the agent, whose sign-ins are kept apart. */
    agent: z.boolean().optional(),
    secret: z.boolean().optional(),
    /** `typed` counts for the address bar. `back` only shows again what stood there before. */
    how: z.enum(['typed', 'back']).optional()
  }),
  /** Where the page goes: once, side by side in several sizes, or nowhere while something covers it. */
  placeBrowser: web.extend({
    frames: z
      .array(
        z.object({
          x: z.number().finite(),
          y: z.number().finite(),
          width: z.number().finite(),
          height: z.number().finite(),
          screen: z
            .object({
              width: z.number().int().min(200).max(3840),
              height: z.number().int().min(200).max(3840)
            })
            .optional()
        })
      )
      .min(1)
      .max(3)
      .nullable(),
    linked: z.boolean().optional()
  }),
  /** `plain` leaves out what is written above the page. */
  freezeBrowser: web.extend({ plain: z.boolean().optional() }),
  closeBrowser: web,
  /** Loads it again after its files have changed, unless that would destroy something. */
  renewPage: web,
  pageErrors: web,
  pageWords: web,
  /** Lets the person write on a page: notes on its parts, or on a picture of it. Nothing ends it. */
  notePage: web.extend({ mode: z.enum(['notes', 'still']).nullable() }),
  /** What was written comes here on its way into a draft, as far as there is room for its pictures. */
  takeNotes: z.strictObject({ sid: id, token: z.uuid(), room: noteRoom }),
  tookNotes: z.strictObject({
    sid: id,
    token: z.uuid(),
    to: z.enum(['chat', 'clipboard']),
    text: z.string().max(400000).optional(),
    /** Those that really went, because there may be more than fit. */
    notes: z.array(z.uuid()).max(mostNotes.notes)
  }),
  /** Lets the person change how a page looks, for as long as they do. Answers whether it began. */
  lookPage: web.extend({ on: z.boolean() }),
  look: looksAt.extend({ command: lookCommand }),
  /** Shows the panel over such a page or file, hides it, or lets go of it. */
  placeLooks: looksAt.extend({ shown: z.boolean().nullable() }),
  freezeLooks: looksAt,
  /** What was typed anywhere counts from now on. Answers with everything that is changed. */
  settleLooks: looksAt,
  /** Whether a file that was just written looks the way its page does. Both have the numbers of their parts. */
  checkLooks: looksAt.extend({ copy: z.string().max(6e6), base: z.string().max(6e6) }),
  /** Shows a file the way it looks. Its text comes along, because it may not be saved yet. */
  openPaper: z.strictObject({
    sid: id,
    paper: paperId,
    file: z.string().max(4096),
    body: z.string().max(6e6),
    round: z.number().int().min(0)
  }),
  /** The pages of a document, shown by the viewer the system of pages brings along. */
  openPages: z.strictObject({ sid: id, paper: paperId, file: file.shape.file }),
  placePaper: z.strictObject({
    paper: paperId,
    /** `wide` lays it out as if there were this much room. */
    spot: z
      .object({
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().finite(),
        height: z.number().finite(),
        wide: z.number().int().min(200).max(3840).optional()
      })
      .nullable()
  }),
  freezePaper: z.strictObject({ paper: paperId }),
  closePaper: z.strictObject({ paper: paperId }),
  /** Something chosen in the menu of a page, at the point it was opened at. */
  pageAct: web.extend({
    act: z.enum(['copy', 'cut', 'paste', 'selectAll', 'save', 'copyImage', 'inspect']),
    x: z.number().int().min(0).max(10000),
    y: z.number().int().min(0).max(10000),
    url: webAddress.optional()
  }),
  /** Takes a page the agent works in, or gives it back. */
  handPage: web.extend({ take: z.boolean() }),
  answerPage: z.object({
    id: z.string().uuid(),
    answer: z.union([
      z.strictObject({ choice: z.enum(['once', 'always', 'never', 'dismiss']) }),
      z.strictObject({
        choice: z.literal('login'),
        user: z.string().max(1000),
        password: z.string().max(1000),
        keep: z.boolean().optional()
      }),
      z.strictObject({ choice: z.literal('known'), login: id }),
      z.strictObject({ choice: z.literal('keep'), user: z.string().max(500) })
    ])
  }),
  logins: empty,
  login: z.discriminatedUnion('do', [
    z.strictObject({
      do: z.literal('add'),
      site: webAddress,
      user: z.string().max(500),
      password: z.string().min(1).max(1000)
    }),
    /** Without a password the old one stays. */
    z.strictObject({
      do: z.literal('edit'),
      id,
      user: z.string().max(500),
      password: z.string().max(1000).optional()
    }),
    z.strictObject({ do: z.literal('remove'), id }),
    z.strictObject({ do: z.literal('back') }),
    z.strictObject({ do: z.literal('ask'), site: z.string().max(300), never: z.boolean() }),
    z.strictObject({ do: z.literal('turn'), off: z.boolean() })
  ]),
  /** Types one into its page. */
  fillLogin: web.extend({ id }),
  /** The system asks who is there first, with these words. */
  openLogin: z.strictObject({ id, how: z.enum(['show', 'copy']), why: z.string().min(1).max(200) }),
  saveLogins: z.strictObject({ why: z.string().min(1).max(200) }),
  /** The list of passwords that was just read goes to the trash. */
  trashBrought: empty,
  /** Keys of the app that should work while a page has the focus. */
  pageKeys: z.object({ keys: z.array(z.string().min(1).max(12)).max(60) }),
  pastPages: z.strictObject({
    query: z.string().max(200).optional(),
    before: z.strictObject({ at: z.number(), id }).optional()
  }),
  forgetHistory: z.union([
    z.strictObject({ url: z.string().max(8192) }),
    z.strictObject({ since: z.number().int().min(0) })
  ]),
  /** What the address bar may finish or offer for these letters. */
  places: z.strictObject({ typed: z.string().max(300) }),
  often: empty,
  siteIcons: z.strictObject({ sites: z.array(z.string().max(300)).max(100) }),
  ideas: z.strictObject({ typed: z.string().max(300), engine: z.enum(engines) }),
  marks: empty,
  mark: z.discriminatedUnion('do', [
    z.strictObject({
      do: z.literal('add'),
      title: z.string().max(500),
      url: webAddress.optional(),
      parent: z.number().int().min(0).optional()
    }),
    z.strictObject({ do: z.literal('edit'), id, title: z.string().max(500), url: webAddress.optional() }),
    z.strictObject({ do: z.literal('remove'), id }),
    z.strictObject({ do: z.literal('move'), id, parent: z.number().int().min(0), before: id.optional() })
  ]),
  saveMarks: empty,
  findBrowsers: empty,
  bring: z.strictObject({ from: z.string().max(100), what: z.array(z.enum(belongings)).min(1) }),
  /** Of the sites that were found just now. Without any, what was read is forgotten. */
  bringSignIns: z.strictObject({ sites: z.array(z.string().max(300)).max(1000) }),
  /** The person chooses a file that another browser has written. */
  bringFile: empty,
  downloads: empty,
  download: z.object({
    id: z.number().int().min(0),
    action: z.enum(downloadActions),
    sure: z.boolean().optional()
  }),
  sites: empty,
  /** Without a verdict the site has to ask again. Without a power the site is forgotten. */
  site: z.object({
    origin: z.string().max(2000),
    power: z.enum(powers).optional(),
    verdict: z.enum(['allow', 'block']).optional()
  }),
  /** Which sites agents may use in every conversation, and whether they have a browser at all. */
  agentSites: z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('list') }),
    z.strictObject({ action: z.literal('use'), on: z.boolean() }),
    z.strictObject({ action: z.literal('remove'), origin: z.string().max(2000) })
  ]),
  clearBrowser: z.object({
    what: z.array(z.enum(['signIns', 'agent', 'cache', 'sites', 'downloads', 'history', 'logins'])).min(1),
    /** Only what this site kept. */
    origin: z.string().max(2000).optional()
  }),
  link: z.object({
    url: z
      .string()
      .url()
      .max(4000)
      .refine((s) => {
        const u = new URL(s)
        return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
      })
  }),
  shells: empty,
  terminals: empty,
  terminal: tid.extend({
    accepted: z.boolean().optional(),
    agent: text.optional(),
    /** Lets Claude Code lead a team, beginning with these words. */
    team: z.string().max(20000).optional(),
    shell: z.enum(['PowerShell', 'cmd', 'Git Bash', 'WSL']).optional()
  }),
  /** Goes on with a conversation in the screen of its own agent, and comes back from it. */
  ownScreen: sid.extend({ on: z.boolean(), accepted: z.boolean().optional() }),
  runCommand: sid.extend({ task: z.enum(commandKinds) }),
  input: tid.extend({ value: z.string().max(100000) }),
  resize: tid.extend({ cols: z.number().int().min(2).max(600), rows: z.number().int().positive().max(300) }),
  kill: tid,
  /** What terminals of a conversation showed before the app was started again. */
  screens: z.object({ sid: id.optional() }),
  keepScreens: z.strictObject({ on: z.boolean() }),
  dropScreens: sid,
  attach: base,
  lookup: base.extend({
    q: text,
    content: z.boolean().optional(),
    symbol: z.boolean().optional(),
    /** Only files whose names end like this. */
    ends: z.array(z.string().min(1).max(12)).max(12).optional()
  }),
  paste: base.extend({
    capture: z.boolean().optional(),
    /** What it is called, without the ending. */
    name: z
      .string()
      .regex(/^[\w-]{1,60}$/)
      .optional(),
    data: z
      .string()
      .max(2700000)
      .regex(/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/)
  }),
  /** Text from a page, sent along like a file. */
  pasteText: base.extend({
    name: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(200000)
  }),
  reference: file,
  /** The files that stand in the drafts of all conversations. */
  holdFiles: z.strictObject({ ids: z.array(z.uuid()).max(mostWaiting.files) }),
  revise: base.extend({
    id,
    action: z.discriminatedUnion('kind', [
      z.object({ kind: z.enum(['edit', 'discard', 'now', 'release']) }),
      z.object({ kind: z.literal('move'), target: id }),
      z.object({
        kind: z.literal('save'),
        body: z.string().trim().min(1).max(200000),
        files: z
          .array(
            z.union([
              z
                .number()
                .int()
                .min(0)
                .max(mostSent - 1),
              z.string().uuid()
            ])
          )
          .max(mostSent)
      })
    ])
  }),
  outline: base,
  nextWords: base,
  /** How the app shows itself outside of its window. */
  present: presence,
  grabScreen: empty,
  allowGrab: empty,
  quick: empty,
  dragOut: z.union([
    base.extend({ files: z.array(z.string().min(1).max(4096)).min(1).max(20) }).strict(),
    z.strictObject({ download: id })
  ]),
  jump: base.extend({ id }),
  send: base.extend({
    interrupt: z.boolean().optional(),
    body: z
      .string()
      .min(1)
      .max(200000)
      .refine((s) => s.trim().length > 0),
    files: z.array(z.string().uuid()).max(mostFiles).default([]),
    /** Skills the person chose for this one request. */
    skills: z.array(skillRef).max(skillLimits.chosen).default([]),
    /** Goes to this bot, and the agent of the conversation stays out of it. */
    bot: id.optional()
  }),
  cancel: base.extend({ id: id }),
  fork: base.extend({ until: id }),
  history: base.extend({ before: id }),
  search: base.extend({ q: text }),
  export: base
}
export type Action = keyof typeof inputs
export type Request<K extends Action> = z.input<(typeof inputs)[K]>
export type Payload<K extends Action> = z.output<(typeof inputs)[K]>
export function validate<K extends Action>(key: K, value: unknown): Payload<K> {
  const input = inputs[key]
  const parsed = (input instanceof z.ZodObject ? input.strict() : input).safeParse(value)
  if (!parsed.success) throw Error('Invalid input ' + key)
  return parsed.data as Payload<K>
}
import type { ChatMessage, PastSession, Snapshot } from './model'
export type Picked = { id: string; name: string; src?: string; picture?: boolean }
/** One thing the person said, and how the answer to it begins. */
export type Heading = { id: number; label: string; created: number; reply?: string | null }
export type FileResult = { undo: string; redo: string; file?: string; created?: boolean }
type Replies = {
  operations: z.output<typeof operations>
  statistics: z.output<typeof statistics>
  library: LibraryState
  skills: SkillReply
  simulate: ReturnType<typeof decide> & { sources: Layer[] }
  scopeRules: number
  inbox: Inbox
  connectorApp: PublicApplication
  preset: Preset
  connectors: Account[]
  googleClient: GoogleState
  feeds: FeedReply
  linkTalk: Talk
  provenance: TraceResult
  exchange: SharedWork[]
  schedule: boolean
  transfer: number
  artifacts: {
    list: (Omit<DocumentVersion, 'body'> & { id: string })[]
    document?: DocumentVersion & { id: string }
  }
  workItem: Work
  brief: Record<'files' | 'progress' | 'decisions' | 'unresolved', string> & { writes: boolean }
  reviseWork: Work
  voice: string
  talk: void
  mobile: {
    hosts: string[]
    endpoint: string
    fingerprint: string
    url: string
    devices: { address: string; id: string; name: string; seen: number }[]
  }
  checkAI: import('./aiAccounts').Availability
  aiAccount: string | boolean | void
  guide: boolean
  sample: number
  tutorial: number
  acceptGuide: boolean
  state: Snapshot
  history: ChatMessage[]
  sideTask: string
  sideFlow: Flow
  goal: boolean
  flowAgent: ChatMessage[]
  keepFlow: { file: string; fresh: boolean }
  innerSteps: ChatMessage[]
  pastSessions: { sessions: PastSession[]; more: boolean }
  pastTalk: { messages: { role: string; body: string; created: number }[]; shortened: boolean }
  bots: BotReply
  place: import('./knowledge').PlaceView
  placeText: { title: string; body: string }
  memory: import('./knowledge').MemoryView
  memoryDrafts: import('../core/knowledge/collect').Draft[]
  collect: import('./knowledge').Learned
  takeOver: { taken: number[]; shortened: number; failed: number }
  jump: ChatMessage[]
  revise: true
  send: true
  attach: Picked[] | undefined
  paste: Picked
  reference: Picked
  holdFiles: void
  outline: Heading[]
  /** Empty when nothing clearly follows. */
  nextWords: string
  present: import('./presence').PresenceReply
  grabScreen: import('./presence').Grabbed
  allowGrab: void
  quick: void
  dragOut: void
  search: import('./model').Hit[]
  lookup: { file: string; line?: number; text?: string }[]
  list: { name: string; dir: boolean }[]
  fileStamp: string
  read: string
  image: string
  fullPath: string
  reading: { text: string; state: 'ready' | 'partial' | 'empty'; trouble?: string }
  showFile: void
  openOutside: 'opened' | 'program'
  saveCopy: { file?: string; name?: string; same?: boolean }
  newNote: FileResult
  keepPicture: string
  trash: FileResult
  fileHistory: FileResult
  save: boolean
  changes: import('./review').Review
  patch: { text: string; version: string }
  gitWords: import('../core/text/gitWords').GitWords
  fileStory: { commits: FileCommit[]; more: boolean }
  storyPatch: string
  lineStory: LineOrigin[]
  prTalk: import('./reviews').ReviewTalk
  answerThread: true
  settleThread: true
  sendNotes: string
  failedLog: { name: string; text: string }
  turnPatch: string
  rewindPlan: import('./model').RewindPlan
  rewind: { undo: string }
  undoRewind: true
  checkouts: import('./worktree').Checkouts
  tidy: { done: number[]; left: number }
  markTree: import('./worktree').Checkouts
  gather: Gathered
  commits: { sha: string; title: string; at: number }[]
  treeOptions: {
    branches: string[]
    current: string
    base: string
    folder: string
    used: string[]
    commands: Commands
  }
  commands: {
    name: string
    commands: Commands
    suggested: Partial<Record<CommandKind, string>>
    /** Ignored files that a new worktree probably needs. */
    local: string[]
  }
  hub: HubAnswer
  hubItem: HubDetail
  openPull: { sid: number; already: boolean }
  saveCommands: true
  prepare: void
  runCommand: true
  startTree: number[]
  openTree: number
  treeReview: import('./worktree').Removal
  treeRemove: boolean
  discard: string
  sync: string
  changePR: string
  ownScreen: { refused?: NoScreen; without?: string[] }
  terminals: { sid: number; pane: number; agent?: string; task?: CommandKind; working?: boolean }[]
  screens: KeptScreens
  dropScreens: KeptScreens
  keepScreens: boolean
  comparison: string
  git: { diff: string; branches: string[]; status: string }
  commit: string
  stage: string
  pr: {
    title: string
    url: string
    number?: number
    state?: string
    isDraft?: boolean
    body?: string
    author?: { login?: string }
    baseRefName?: string
    headRefName?: string
    headRefOid?: string
    additions?: number
    deletions?: number
    changedFiles?: number
    mergeable?: string
    mergeStateStatus?: string
    reviewDecision?: string
    statusCheckRollup?: {
      name?: string
      workflowName?: string
      detailsUrl?: string
      context?: string
      conclusion?: string
      state?: string
      status?: string
    }[]
  }
  prDiff: string
  openPR: string
  reviewPR: string
  shells: string[]
  terminal: string
  browse: { state: PageState; entries: string[]; asks: PageAsk[] }
  preview: true
  placeBrowser: void
  freezeBrowser: string[]
  closeBrowser: void
  renewPage: import('./browser').Renewed
  pageErrors: import('./browser').PageTrouble[]
  pageWords: { title: string; url: string; text: string }
  pasteText: Picked
  followFiles: void
  notePage: boolean
  takeNotes: NoteParcel | null
  /** Whether it was still waited for. Only then may it go into the draft. */
  tookNotes: boolean
  lookPage: boolean
  look: void
  placeLooks: void
  /** Pictures of the panel and where they lie over the page. */
  freezeLooks: { src: string; x: number; y: number; width: number; height: number }[]
  settleLooks: Looked | undefined
  checkLooks: { name: string; what: string }[] | undefined
  openPaper: boolean
  openPages: boolean
  placePaper: void
  freezePaper: string
  closePaper: void
  pageAct: void
  answerPage: void
  logins: LoginBook
  login: LoginBook
  fillLogin: boolean
  openLogin: string
  saveLogins: boolean
  trashBrought: void
  handPage: void
  agentSites: { on: boolean; sites: { origin: string; level: import('./browser').SiteLevel }[] }
  pageKeys: void
  pastPages: Visit[]
  forgetHistory: void
  places: Place[]
  often: Place[]
  siteIcons: Record<string, string>
  ideas: string[]
  marks: Mark[]
  mark: number | undefined
  saveMarks: boolean
  findBrowsers: FoundBrowser[]
  bring: Brought
  bringSignIns: number
  bringFile: Brought | null
  downloads: Download[]
  /** `program` when opening may start something, and nobody said yes to that yet. */
  download: void | 'program'
  sites: SitePowers[]
  site: void
  clearBrowser: void
  ports: number[]
  due: number[]
  invite: string
  directory: DirectoryResult
  report: import('./organization/report').Report
  companyLogin: LoginReply
  connect: number
  founding: FoundingState
  invitation: InvitationReply
  openedLink: string
  linkAddress: string[]
  probe: { version: string; status: boolean | null }
  listModels: boolean
  servers: ServerRow[]
  addServers: ServerRow[]
  serverPlan: import('../core/agents/servers').ServerPlan | null
  editServer: ServerRow[]
  switchServer: ServerRow[]
  dropServer: ServerRow[]
  seenServers: { seen: SeenServer[]; failed: string[] }
  takeServers: ServerRow[]
  toolSources: ToolSources
  relink: ToolSources
  programVersion: ProgramVersion | null
  updateProgram: string
  park: number
  reread: z.output<typeof plugin>
  importJson: z.output<typeof theme> | z.output<typeof plugin> | undefined
  update: UpdateState
  transform: string
  policy: unknown
  trustFolder: boolean
  folder: number | undefined
  create: number
}
export type Reply<K extends Action> = K extends keyof Replies ? Replies[K] : unknown
export type Handlers = { [K in Action]: readonly [(typeof inputs)[K], (p: Payload<K>) => unknown] }
export type KeptScreens = {
  on: boolean
  list: { id: string; pane: number; agent?: string; task?: CommandKind; at: number; text: string }[]
}
export type NotificationArgs =
  | [kind: 'update', data: UpdateState]
  | [kind: 'storageError']
  | [kind: 'reload']
  | [kind: 'refresh', data?: number]
  /** Something arrived from the tools of a server, or could not be read. */
  | [kind: 'letters']
  | [kind: 'linkTalk', data: Talk]
  | [kind: 'chunk', data: { sid: number; id: number; part: string }]
  | [kind: 'finish', data: number]
  | [kind: 'cloning', data: CloneState]
  | [kind: 'openTalk', data: number]
  | [kind: 'founding', data: FoundingState]
  /** The app was opened with a link for joining an organization. */
  | [kind: 'openedLink']
  /** Something was chosen in the menu of the app. */
  | [kind: 'menu', data: string]
  | [kind: 'note', data: { sid: number; value: string }]
  | [kind: 'output', data: { k: string; value: string }]
  | [kind: 'exit', data: string]
  /** A registered command runs from now on. */
  | [kind: 'began', data: string]
  | [
      kind: 'ended',
      data: {
        sid: number
        pane: number
        task: CommandKind
        /** The command as it was written. */
        words: string
        code: number
        stopped: boolean
        tail: string
        /** It was over before anyone looked. */
        past?: boolean
      }
    ]
  | [
      kind: 'talk',
      data: { sid: number } & (
        | { kind: 'ready' | 'quiet' }
        | { kind: 'level'; value: number }
        | { kind: 'draft' | 'said'; text: string }
        | {
            kind: 'ended'
            reason: 'person' | 'idle' | 'locked' | 'denied' | 'noMic' | 'language' | 'engine'
          }
      )
    ]
  | [kind: 'serving', data: { sid: number; port: number }]
  /** A terminal rang, said something, or ended by itself. */
  | [kind: 'called', data: { sid: number; pane: number; agent?: string; words?: string; over?: number }]
  /** An agent in a terminal began or ended to work. */
  | [kind: 'working', data: { sid: number; pane: number; on: boolean }]
  /** A conversation came back from the screen of its agent. */
  | [kind: 'cameBack', data: CameBack]
  | [kind: 'capture', data: PageShot]
  | [kind: 'matches', data: PageAt & { index: number; count: number }]
  /** Gone for good: it closed itself, so that its tab has nothing left to show. */
  | [kind: 'pageClosed', data: PageAt]
  | [
      kind: 'pageOpened',
      data: PageAt & { url: string; from: number; front: boolean; agent?: boolean; secret?: boolean }
    ]
  | [kind: 'filesChanged', data: { sid: number }]
  | [kind: 'browserState', data: PageState]
  /** Notes wait to be taken into the draft of this conversation. */
  | [kind: 'notesReady', data: { sid: number; token: string }]
  /** Without a state it is over, because the page went somewhere or was let go. */
  /** A person pressed a link in a document with pages, or wants to keep a copy of it. */
  | [kind: 'paperSaid', data: { paper: number; url?: string; save?: boolean; gone?: boolean }]
  | [kind: 'looks', data: LookAt & { state?: Looked; over?: boolean; pending?: boolean }]
  /** What the person wants of the app from that panel. */
  | [kind: 'looksSaid', data: LookAt & { say: 'leave' | 'save' | 'attach'; text?: string }]
  | [kind: 'pageAsk', data: PageAsk]
  | [kind: 'pageAskOver', data: string]
  | [kind: 'pageMenu', data: PageMenu]
  | [kind: 'pageFull', data: PageAt & { on: boolean }]
  /** A key was pressed in a page. `app` tells that it belongs to the whole window. */
  | [kind: 'pageKey', data: PageAt & { key: string; shift: boolean; app: boolean }]
  | [kind: 'downloads', data: Download[]]
  | [kind: 'marks', data: Mark[]]
  /** Something was kept, or could not be. */
  | [kind: 'loginsChanged', data: { kept?: string; failed?: string }]
  | [kind: 'learned', data: { sid: number; asked: boolean } & import('./knowledge').Learned]
  /** What the person put off is there again. */
  | [kind: 'back', data: import('./bots').Back[]]
  | [kind: 'attachImage', data: { sid: number; file: Picked }]
/** Why a conversation cannot go to the screen of its agent now. */
export type NoScreen =
  'busy' | 'beside' | 'question' | 'copy' | 'unsent' | 'read' | 'rules' | 'folder' | 'missing' | 'kind'
/** What came back from there. */
export type CameBack = {
  sid: number
  /** How many things were said. */
  said: number
  /** The person cleared the conversation there, so that it knows nothing of before. */
  cleared?: boolean
  /** Which conversation it was could not be told. */
  unsure?: boolean
  /** It ended by itself with an error, and this is what it showed last. */
  trouble?: string
}
export type Bridge = {
  call: <K extends Action>(key: K, value?: Request<K>) => Promise<Reply<K>>
  listen: (fn: (...args: NotificationArgs) => void) => () => void
  /** Where something that was dropped here lies. Empty for what is no file. */
  placeOf: (file: File) => string
}
