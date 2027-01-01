const direct: Record<string, string> = {
  codex: 'codex',
  claude: 'claude',
  pi: 'pi',
  amp: 'amp',
  aider: 'aider'
}
const acp: Record<string, string> = {
  codebuddy: 'codebuddy --acp',
  opencode: 'opencode acp --pure',
  opencode2: 'opencode2 acp',
  'mimo-code': 'mimo acp',
  omp: 'omp acp',
  'qoder-cn': 'qoderclicn --acp',
  gemini: 'gemini --acp --approval-mode default',
  antigravity: 'agy acp --sandbox',
  goose: 'goose acp',
  kilo: 'kilo acp',
  kiro: 'kiro-cli acp --agent-engine v3 --auth-method cli',
  aug: 'auggie --acp',
  cline: 'cline --acp',
  cursor: 'cursor-agent --disable-auto-update acp',
  droid: 'droid exec --output-format acp',
  kimi: 'kimi acp',
  'qwen-code': 'qwen --acp --approval-mode default',
  hermes: 'hermes acp',
  copilot: 'copilot --acp',
  grok: 'grok agent stdio',
  devin: 'devin acp --process-model in-process',
  muse: 'muse acp',
  dsh: 'dsh --profile acp',
  fx: 'fx acp'
}
const tui: Record<string, string> = {
  openclaude: 'openclaude',
  autohand: 'autohand',
  'minimax-code': 'mcode',
  'prime-agent': 'prime-agent',
  qoder: 'qodercli',
  crush: 'crush',
  codebuff: 'codebuff',
  freebuff: 'freebuff',
  'command-code': 'command-code',
  continue: 'cn',
  'mistral-vibe': 'vibe',
  rovo: 'acli rovodev run',
  openclaw: 'openclaw',
  ante: 'ante',
  trae: 'traecli',
  zcode: 'zcode',
  reasonix: 'reasonix',
  jcode: 'jcode'
}
const commands: Record<string, string> = { ...direct, ...acp, ...tui }
export { direct, acp, tui, commands }

// Interactive terminals have none of the restrictions added by the chat adapter.
export function unrestricted(provider: string) {
  return (
    ['ACP', 'MCP'].includes(provider) ||
    (Object.hasOwn(commands, provider) && !['codex', 'claude'].includes(provider))
  )
}
export function editKey(id: number, provider: string) {
  return 'edits:' + id + ':' + provider
}
/**
 * What an agent may do without a person: only read, change files and ask before commands, or everything.
 */
export const accesses = ['read', 'edit', 'full'] as const
export type Access = (typeof accesses)[number]
/** The stricter of two. */
export const least = (a: Access, b: Access) => accesses[Math.min(accesses.indexOf(a), accesses.indexOf(b))]
/** These run every command on their own, so there is nothing between off and everything. */
const silent = ['pi', 'amp', 'aider']
export function accessChoices(provider: string): readonly Access[] {
  if (silent.includes(provider)) return ['read', 'full']
  return ['codex', 'claude'].includes(provider) || unrestricted(provider) ? accesses : []
}
/** Reads a saved choice. Earlier versions kept a plain yes or no, which never meant everything. */
export function savedAccess(value: unknown, provider: string): Access {
  const access =
    value === true ? 'edit' : accesses.includes(value as Access) ? (value as Access) : ('read' as const)
  return access === 'edit' && silent.includes(provider) ? 'full' : access
}

/** Product names. Anything else is shown the way its command is written, starting with a capital. */
const titles: Record<string, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  codebuddy: 'CodeBuddy',
  opencode: 'OpenCode',
  opencode2: 'OpenCode 2',
  'mimo-code': 'MiMo Code',
  omp: 'OMP',
  'qoder-cn': 'Qoder CN',
  gemini: 'Gemini CLI',
  aug: 'Auggie',
  'qwen-code': 'Qwen Code',
  copilot: 'GitHub Copilot',
  dsh: 'DSH',
  fx: 'FX',
  openclaude: 'OpenClaude',
  'minimax-code': 'MiniMax Code',
  'prime-agent': 'Prime Agent',
  'command-code': 'Command Code',
  'mistral-vibe': 'Mistral Vibe',
  rovo: 'Rovo Dev',
  openclaw: 'OpenClaw'
}
export const providerTitle = (id: string) =>
  Object.hasOwn(titles, id) ? titles[id] : id.charAt(0).toUpperCase() + id.slice(1)
