import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentOptions, AgentResult, Thread } from '../../shared/model'
import { writers } from '../../shared/integrations/inbox'
import { agent } from './agents'
import { api } from './api'
import { offline } from './offline'

type Organization = Pick<ReturnType<typeof import('../organization/org').organization>, 'guard' | 'finish'>
type AccountFor = ReturnType<typeof import('./accounts').accounts>['draft']
export const isWriter = (provider: string) => Object.hasOwn(writers, provider)

/** Asks an AI for text and nothing else: no tools, no files, no project, no earlier conversation. */
export function words(org: Organization, accountFor?: AccountFor) {
  return async function (
    thread: Thread,
    { system, body, config }: { system: string; body: string; config: AgentOptions['config'] }
  ) {
    const local = thread.provider === 'offline'
    const writer = isWriter(thread.provider)
    const account = local ? undefined : accountFor?.(thread)
    const task: import('../sessions/runner').RunPolicy & { sid: number; body: string } = {
      body: '',
      accountKind: account?.kind,
      sid: thread.id
    }
    org.guard(thread, task)
    const start = Date.now()
    const release = account?.acquire()
    // An empty place, so that nothing of the project or the person can end up in the answer.
    const place = writer ? mkdtempSync(join(tmpdir(), 'draft-')) : ''
    let text = ''
    let result: AgentResult = {}
    try {
      result = await (local ? offline : writer ? agent : api)({
        ...(writer && { env: account?.env, wordsOnly: system }),
        limits: account?.limits,
        thread: writer ? { ...thread, root: place, remote: null, effort: '' } : thread,
        body,
        config,
        context: '',
        images: [],
        files: [],
        signal: AbortSignal.timeout(90000),
        access: 'read',
        emit: (part, role) => {
          if (!role || role === 'assistant') text = (text + part).slice(0, 16000)
        },
        ask: async () => null,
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
