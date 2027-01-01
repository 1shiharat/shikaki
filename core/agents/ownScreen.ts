import { forClaude, type ServerPlan } from './servers'

/** The agents whose own screen can go on with a conversation, and give it back. */
export const ownScreens = ['claude', 'codex'] as const
export type OwnScreen = (typeof ownScreens)[number]
export const hasScreen = (provider: string): provider is OwnScreen =>
  (ownScreens as readonly string[]).includes(provider)

/** Reading only is what it begins with. In its own screen the person can always let it do more. */
const claudeModes = { read: 'plan', edit: 'acceptEdits', full: 'bypassPermissions' }
const codexModes = {
  read: ['read-only', 'on-request'],
  edit: ['workspace-write', 'on-request'],
  full: ['danger-full-access', 'never']
}
type Server = { name: string; plan: ServerPlan }
type Launch = {
  provider: OwnScreen
  /** The conversation it goes on with. */
  remote: string | null
  /** The number a new conversation gets. Only Claude Code lets us choose it. */
  fresh: string
  access: keyof typeof claudeModes
  model: string
  effort: string
  agent?: string
  /** What the person allowed for the rest of the conversation. */
  rules?: string[]
  /** Files only the person can read. No key and no word of theirs shows in the list of programs. */
  files?: { premise?: string; servers?: string }
  /** What Codex is told at the start. It has no file for it. */
  premise?: string
  servers?: Server[]
  /** The rules allow no tools from outside, so those of the person's own settings stay away as well. */
  strict?: boolean
}

/** Codex has no private way to a key here, so a server that needs one stays away. */
export const keyless = ({ plan }: Server) =>
  plan.kind === 'program'
    ? !Object.keys(plan.env).length
    : plan.transport !== 'sse' && !Object.keys(plan.headers).length

/** The file Claude Code reads its servers from. */
export const claudeServers = (list: Server[]) =>
  JSON.stringify({ mcpServers: Object.fromEntries(list.map((x) => [x.name, forClaude(x.name, x.plan)])) })

const toml = (value: string | string[]): string =>
  Array.isArray(value)
    ? '[' + value.map(toml).join(',') + ']'
    : JSON.stringify(value).replaceAll('\x7f', '\\u007f')
const codexServer = ({ name, plan }: Server) =>
  `mcp_servers.${name}=` +
  (plan.kind === 'program'
    ? `{command=${toml(plan.command)},args=${toml(plan.args)}}`
    : `{url=${toml(plan.url)}}`)

/** How a program is started, so that it opens its own screen with the conversation in it. */
export function screenArgs(x: Launch): string[] {
  if (x.provider === 'claude')
    return [
      '--permission-mode',
      claudeModes[x.access],
      ...(x.access !== 'read' && x.rules?.length ? ['--allowedTools', ...x.rules] : []),
      ...(x.strict ? ['--strict-mcp-config'] : []),
      ...(x.files?.servers ? ['--mcp-config', x.files.servers] : []),
      ...(x.files?.premise ? ['--append-system-prompt-file', x.files.premise] : []),
      ...(x.effort ? ['--effort', x.effort] : []),
      ...(x.model ? ['--model', x.model] : []),
      ...(x.agent && x.access !== 'read' ? ['--agent', x.agent] : []),
      ...(x.remote ? ['--resume', x.remote] : ['--session-id', x.fresh])
    ]
  const [sandbox, approval] = codexModes[x.access]
  const config = [
    `approval_policy="${approval}"`,
    // It costs more, so nobody gets it without asking.
    'features.fast_mode=false',
    'service_tier="default"',
    ...(x.effort ? [`model_reasoning_effort=${toml(x.effort)}`] : []),
    ...(!x.remote && x.premise ? [`developer_instructions=${toml(x.premise)}`] : []),
    ...(x.servers ?? []).filter(keyless).map(codexServer)
  ]
  return [
    ...(x.remote ? ['resume', x.remote] : []),
    '--sandbox',
    sandbox,
    ...(x.model ? ['--model', x.model] : []),
    ...config.flatMap((line) => ['-c', line])
  ]
}

const uuid = '[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}'
/** Which conversation the program names when it ends. It may be another one than it began with. */
export function lastNamed(tail: string) {
  const found = [
    ...tail.slice(-1500).matchAll(new RegExp(`(?:claude\\b[^\\n]*--resume|codex resume)\\s+(${uuid})`, 'g'))
  ]
  return found.at(-1)?.[1]
}

/** Whether the title a program gives its window says that it works. Both turn a sign in front of it. */
export const worksBy = (title: string) => /^[\u2800-\u28ff◐◑◒◓✢✶✻✽]/.test(title)
