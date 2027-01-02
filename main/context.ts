import type { open } from './storage/store'
import type { runner } from './sessions/runner'
import type { Events, Thread } from '../shared/model'
export type Store = ReturnType<typeof open>
export type Shell = { s: Store; win: Electron.BrowserWindow; dialog: Electron.Dialog }
export type Workspace = Shell & {
  identities?: ReturnType<typeof import('./agents/accounts').accounts>
  r: ReturnType<typeof runner>
  events: Events
  providers: () => string[]
  /** Brings what the person wrote to a bot, or to those of a room. Otherwise it is for the agent. */
  give: (
    p: { sid: number; bot?: number; body: string },
    files: import('../shared/model').Attachment[]
  ) => boolean
  /** What stands for the skills of a request until it runs. */
  chosen: (
    refs: string[],
    request?: { sid: number; body: string; files: import('../shared/model').Attachment[] }
  ) => Promise<import('../shared/model').Attachment[]>
  /** Hands over the terminals to the conversations that go on in one. */
  own: (
    terminals: Pick<
      ReturnType<typeof import('./files/terminals').terminals>,
      'own' | 'finish' | 'working' | 'gone'
    >
  ) => void
  guard: (thread: Thread, task: import('./sessions/runner').RunPolicy) => void
  /** The files that stand in drafts. */
  waiting: ReturnType<typeof import('./files/waiting').waitingFiles>
}
