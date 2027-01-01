import type { ServerPlan } from '../core/agents/servers'

/** A server of tools as the settings show it. What is secret stays behind. */
export type ServerRow = {
  name: string
  on: boolean
  kind: ServerPlan['kind']
  place: string
  /** The names of what is given along, such as `TOKEN`. */
  keys: string[]
  /** It speaks in the older way that Codex does not know. */
  sse: boolean
}
/** One that another program of this computer knows. */
export type SeenServer = {
  name: string
  from: 'claude' | 'codex' | 'folder'
  file: string
  place: string
  keys: string[]
  known: boolean
}
/** How a server does in a conversation. */
export type ToolSource = {
  name: string
  state: 'on' | 'wait' | 'login' | 'failed' | 'off'
  trouble?: string
  tools: string[]
  /** Whether it comes from the settings of Shikaki and not from those of the agent. */
  own: boolean
}
export type ToolSources = {
  /** The agent is there and was asked. Otherwise this is what the next request will bring. */
  live: boolean
  /** Why no servers are given to the agent. */
  without?: 'read' | 'rules' | 'provider'
  sources: ToolSource[]
}
/** The servers that go to an agent. The version changes with everything in them. */
export type GivenServers = { version: string; list: { name: string; plan: ServerPlan }[] }
/** How new a program of an agent is. */
export type ProgramVersion = {
  version: string
  latest?: string
  behind: boolean
  /** What would be run to bring it up to date. */
  words?: string
}
