import { foreseeing, lastWords, readNextWords } from '../../core/text/nextWords'
import type { AgentOptions, Thread } from '../../shared/model'
import { inputs, type Payload } from '../../shared/ipc'
import { isWriter, type words } from '../agents/words'
import type { Store } from '../context'
import { canNotice } from '../knowledge/collect'

/** Proposes what the person may say next. It is only asked for when they have turned it on. */
export function nextWords(
  s: Store,
  ask: ReturnType<typeof words>,
  config: AgentOptions['config'],
  busy: (sid: number) => boolean
) {
  const asking = new Set<number>()
  return [
    inputs.nextWords,
    async ({ sid }: Payload<'nextWords'>) => {
      const t = s.thread(sid)
      if (!canNotice(t.provider) || busy(sid) || asking.has(sid)) return ''
      const talk = lastWords(s.history(sid))
      if (!talk) return ''
      const writer = isWriter(t.provider)
      const body = JSON.stringify(talk)
      const send = (thread: Thread) =>
        ask(thread, {
          system: foreseeing,
          body: writer ? body : foreseeing + '\n\n' + body,
          config: writer ? () => ({}) : config
        })
      asking.add(sid)
      try {
        // A small model is enough. Where the rules do not allow it, the one of the conversation does it.
        const { text, report } = await (writer
          ? send({ ...t, model: 'haiku', effort: '' }).catch((e) => {
              if (e instanceof Error && e.message === 'Policy') return send(t)
              throw e
            })
          : send(t))
        report()
        return readNextWords(text)
      } catch {
        // Nobody asked for it, so nobody needs to hear that it did not work.
        return ''
      } finally {
        asking.delete(sid)
      }
    }
  ] as const
}
