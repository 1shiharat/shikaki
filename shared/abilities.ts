import { apis } from './apis'
import { acp } from './catalog'

/** What an AI can do for a bot. Everything that depends on it asks here, and no name stands anywhere else. */
export type Ability = {
  /**
   * How it gets the tools of Shikaki: in its own way, as a server it starts, as functions of its service, or
   * not at all. A bot without them could not even remember.
   */
  tools: 'own' | 'bridge' | 'api' | 'none'
  /** It keeps a conversation itself. The others are told what was said lately, each time. */
  resumes: boolean
  /** It works in the folder, with files and commands of its own. */
  hands: boolean
  /** It is certain to change nothing when it may only read, whatever it is told. */
  reads: boolean
  /** The most it may do while nobody watches. Nothing at all when it cannot be held to reading. */
  alone: 'act' | 'read' | 'none'
  /** It can be held to the tools it is handed for one task, with no files, commands or servers of its own. */
  only: boolean
}
const own: Ability = { tools: 'own', resumes: true, hands: true, reads: true, alone: 'act', only: false }
const nothing: Ability = {
  tools: 'none',
  resumes: false,
  hands: false,
  reads: false,
  alone: 'none',
  only: false
}
const known: Record<string, Ability> = {
  claude: { ...own, only: true },
  codex: own,
  // Started with rules of its own, it has nothing to change anything with. See main/agents/opencode.ts.
  opencode: { tools: 'bridge', resumes: true, hands: true, reads: true, alone: 'read', only: false }
}
/** Whether these ask before they change something is up to them, so nobody can promise it. */
const asking: Ability = {
  tools: 'bridge',
  resumes: true,
  hands: true,
  reads: false,
  alone: 'none',
  only: false
}
/** They answer with words alone. What they can touch is what Shikaki hands them. */
const service: Ability = { ...nothing, tools: 'api', reads: true, alone: 'read', only: true }

export function ability(provider: string): Ability {
  if (Object.hasOwn(known, provider)) return known[provider]
  if (Object.hasOwn(acp, provider) || provider === 'ACP') return asking
  if (Object.hasOwn(apis, provider)) return service
  return nothing
}
/** Whether a bot can work with it. `bridged` tells whether this computer can start such a server. */
export const serves = (provider: string, bridged = true) => {
  const { tools } = ability(provider)
  return tools !== 'none' && (tools !== 'bridge' || bridged)
}
