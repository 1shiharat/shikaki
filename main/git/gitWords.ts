import { condensed, describing, readGitWords } from '../../core/text/gitWords'
import type { AgentOptions, Thread } from '../../shared/model'
import { inputs, type Payload } from '../../shared/ipc'
import { isWriter, type words } from '../agents/words'
import type { Store } from '../context'
import { canNotice } from '../knowledge/collect'
import { trustedRoot } from '../storage/trust'
import { run } from './git'

const flags = ['--no-ext-diff', '--no-textconv', '--no-color', '--unified=3']
/** Lets the AI of the conversation put a change into words, or two sides together. Only when asked, and nothing is written. */
export function gitWords(s: Store, ask: ReturnType<typeof words>, config: AgentOptions['config']) {
  async function send(t: Thread, system: string, value: object) {
    if (!canNotice(t.provider)) throw Error('No words')
    const writer = isWriter(t.provider)
    const body = JSON.stringify(value)
    const { text, report } = await ask(t, {
      system,
      body: writer ? body : system + '\n\n' + body,
      config: writer ? () => ({}) : config
    })
    const found = readGitWords(text)
    if (!found) throw Error('No words')
    report()
    return found
  }
  return [
    inputs.gitWords,
    async ({ sid, about }: Payload<'gitWords'>) => {
      const t = s.thread(sid)
      const { language } = about
      if (about.kind === 'conflict') {
        const { ours, theirs, base, before, after, file } = about
        const found = await send(t, describing.conflict, {
          language,
          file,
          before,
          ours,
          base,
          theirs,
          after
        })
        // The lines around must not run into the last one.
        const last = (ours || theirs).endsWith('\n')
        return {
          ...found,
          body: last && found.body && !found.body.endsWith('\n') ? found.body + '\n' : found.body
        }
      }
      const root = trustedRoot(s, t.root)
      const git = (...args: string[]) => run(root, 'git', ['--no-pager', ...args])
      const range = about.kind === 'pull' ? about.base + '...HEAD' : about.staged ? '--cached' : 'HEAD'
      const [diff, history] = await Promise.all([
        // Before the first commit there is nothing to compare with.
        git('diff', ...flags, range, '--').catch((e: unknown) =>
          about.kind === 'commit' ? git('diff', ...flags, '--cached', '--') : Promise.reject(e)
        ),
        about.kind === 'pull'
          ? git('log', '-40', '--format=%s%n%b', about.base + '..HEAD', '--')
          : git('log', '-12', '--format=%s').catch(() => '')
      ])
      if (!diff.trim()) throw Error('No changes')
      const { files, text } = condensed(diff)
      return send(t, describing[about.kind], {
        language,
        ...(about.kind === 'pull'
          ? { commits: history.slice(0, 6000) }
          : { earlier: history.split('\n').filter(Boolean) }),
        files,
        change: text
      })
    }
  ] as const
}
