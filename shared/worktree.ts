import { z } from 'zod'
import type { Reply } from './ipc'

export const operations = ['merge', 'rebase', 'cherryPick', 'revert', 'bisect'] as const
export const treeStates = ['', 'todo', 'doing', 'review', 'stuck', 'done'] as const
/** What the person says about a folder. It stays on this computer. */
export const treeMark = z.strictObject({ state: z.enum(treeStates), note: z.string().trim().max(2000) })
export type TreeMark = z.output<typeof treeMark>
/** One folder that conversations run in, as Git sees it. */
export type Checkout = {
  project: number
  root: string
  state: 'ready' | 'plain' | 'untrusted' | 'missing'
  /** Identifies the repository shared by every worktree. */
  repo: string
  name: string
  main: boolean
  branch: string
  changes: number
  conflicts: number
  ahead: number
  behind: number
  upstream: string
  operation?: (typeof operations)[number]
  mark?: TreeMark
}
/** A worktree that exists on disk but has no conversation yet. */
export type Unopened = { repo: string; path: string; branch: string }
export type Checkouts = { list: Checkout[]; unopened: Unopened[] }
export const removalStops = ['main', 'bot', 'running', 'queued', 'scheduled', 'locked', 'nested'] as const
export type Removal = {
  token: string
  path: string
  branch: string
  changes: string[]
  ignored: number
  unpushed: number
  sessions: number[]
  drafts: number
  terminals: number
  stops: (typeof removalStops)[number][]
}
export type PullRequest = Reply<'pr'>
export function branchFolder(branch: string) {
  return branch.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'worktree'
}
