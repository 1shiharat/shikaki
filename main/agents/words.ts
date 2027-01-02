import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentOptions, AgentResult, AgentTools, Thread } from '../../shared/model'
import { writers } from '../../shared/integrations/inbox'
import { agent } from './agents'
import { api } from './api'
import { offline } from './offline'

type Organization = Pick<ReturnType<typeof import('../organization/org').organization>, 'guard' | 'finish'>
type AccountFor = ReturnType<typeof import('./accounts').accounts>['draft']
export const isWriter = (provider: string) => Object.hasOwn(writers, provider)

/** For a request that belongs to no conversation. */
export const nowhere = (x: Pick<Thread, 'provider' | 'model' | 'effort'>): Thread => ({
  ...x,
  id: 0,
  project: 0,
  root: '',
  title: '',
  remote: null,
  updated: 0,
  pinned: 0,
  archived: 0,
  unread: 0
})
/** Asks an AI for text and nothing else: no tools, no files, no project, no earlier conversation. */
export function words(org: Organization, accountFor?: AccountFor) {
  return async function (
    thread: Thread,
    {
      system,
      body,
      config,
      alone,
      most = 16000,
      tools,
      signal = AbortSignal.timeout(90000),
      heard,
      asked
    }: {
      system: string
      body: string
      /** Without it, the account that was chosen for this AI says where it is. */
      config?: AgentOptions['config']
      /** It belongs to no conversation and no folder. */
      alone?: boolean
      most?: number
      /** All it can do. Without any it only writes. */
      tools?: AgentTools
      signal?: AbortSignal
      heard?: (part: string) => void
      /** It wanted something that it was not given. */
      asked?: () => void
    }
  ) {
    const local = thread.provider === 'offline'
    const writer = isWriter(thread.provider)
    const account = local ? undefined : accountFor?.(thread)
    const task: import('../sessions/runner').RunPolicy & { sid: number; body: string } = {
      body: '',
      accountKind: account?.kind,
      sid: thread.id
    }
    if (!alone) org.guard(thread, task)
    const start = Date.now()
    // An empty place, so that nothing of the project or the person can end up in the answer.
    const place = writer || alone ? mkdtempSync(join(tmpdir(), 'draft-')) : ''
    let release: (() => void) | undefined
    let text = ''
    let result: AgentResult = {}
    try {
      if (alone) org.guard(thread, task, place)
      release = account?.acquire()
      result = await (local ? offline : writer ? agent : api)({
        ...(writer && { env: account?.env, [tools ? 'only' : 'wordsOnly']: system }),
        tools,
        limits: account?.limits,
        thread: writer
          ? { ...thread, root: place, remote: null, effort: tools ? thread.effort : '' }
          : thread,
        body,
        config: config ?? (() => account?.settings ?? {}),
        context: '',
        images: [],
        files: [],
        signal,
        access: 'read',
        // What was used counts also when it breaks off.
        used: (usage) => (result = { ...result, usage }),
        emit: (part, role) => {
          if (role && role !== 'assistant') return
          text = (text + part).slice(0, most)
          heard?.(part)
        },
        ask: async () => {
          asked?.()
          return null
        },
        plugin: async () => {
          throw Error('Denied')
        }
      })
    } finally {
      release?.()
      if (place) rmSync(place, { recursive: true, force: true })
      account?.record(undefined, result)
    }
    return {
      text: text.trim(),
      /** Reports the use to the organization, without the text, once the answer was accepted. */
      report: () =>
        org.finish({
          task: { ...task, include: false },
          state: 'done',
          duration: Date.now() - start,
          t: thread,
          result,
          reply: ''
        })
    }
  }
}
