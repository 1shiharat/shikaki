import { useEffect, useRef } from 'react'
import { Columns2, CornerUpLeft, Grid2x2, RotateCw, Rows2, SquareTerminal, Unplug } from 'lucide-react'
import type { ITheme } from '@xterm/xterm'
import { ownPane } from '../../core/work/commands'
import type { CameBack, NoScreen } from '../../shared/ipc'
import type { Run, Snapshot, Thread } from '../../shared/model'
import type { TerminalLook } from '../../shared/theme'
import { splitActs, tellSplit, SplitTerminals } from '../files/split'
import { mostPanes, type Split } from '../files/panes'
import { Counted } from '../git/counted'
import { providerName, tr } from '../i18n'
import { verify } from '../shell/controls'
import { toast } from '../shell/toast'
import { folderName } from '../sidebar/rows'
import { besideOwn, changeOwnSplit, forgetOwnSplit, withOwn } from './ownPanes'

const reasons: Record<NoScreen, string> = {
  busy: 'ownNoBusy',
  beside: 'ownNoBeside',
  question: 'ownNoQuestion',
  copy: 'ownNoCopy',
  unsent: 'ownNoUnsent',
  rules: 'ownNoRules',
  folder: 'ownNoFolder',
  missing: 'ownNoMissing',
  kind: 'ownNoKind',
  read: 'ownNoRules'
}
const named = (key: string, provider: string) => tr(key).replaceAll('{name}', providerName(provider))

/** Goes on with a conversation in the screen of its agent. What stands in the way is said in words. */
export async function openOwn({ id: sid, provider }: Pick<Thread, 'id' | 'provider'>, run: Run) {
  let found = await run('ownScreen', { sid, on: true })
  if (found?.refused === 'read') {
    if (!(await verify(named('ownReadAsk', provider), true, tr('openIt')))) return
    found = await run('ownScreen', { sid, on: true, accepted: true })
  }
  if (found?.refused) toast(named(reasons[found.refused], provider))
  else if (found) withOwn(sid)
}
/** Comes back to the chat. Work that still goes on there would end, and so would the terminals beside it. */
export async function leaveOwn(sid: number, own: Snapshot['own'], run: Run) {
  const beside = besideOwn(sid)
  const running = beside.length ? await window.shikaki.call('terminals').catch(() => []) : []
  const ends = running.filter((x) => x.sid === sid && beside.includes(x.pane))
  const asks = [
    own?.working && tr('ownStopAsk'),
    ends.length > 0 && tr('ownBesideAsk').replace('{n}', String(ends.length))
  ].filter(Boolean)
  if (asks.length && !(await verify(asks.join('\n'), true, tr('ownBack')))) return
  for (const { pane } of ends) void window.shikaki.call('kill', { sid, pane })
  forgetOwnSplit(sid)
  if (own) await run('ownScreen', { sid, on: false })
}

/** Says what came back, also from a conversation nobody looks at. */
export function useCameBack(on: {
  name: (sid: number) => string
  provider: (sid: number) => string
  show: (sid: number) => void
}) {
  const latest = useRef(on)
  latest.current = on
  useEffect(
    () =>
      window.shikaki.listen((...[kind, data]) => {
        if (kind !== 'cameBack') return
        const { name, provider, show } = latest.current
        const { sid, said, unsure, trouble } = data as CameBack
        const where = name(sid)
        const action = where ? { label: tr('openIt'), run: () => show(sid) } : undefined
        if (trouble)
          return toast(
            where + named('ownTrouble', provider(sid)) + '\n' + trouble.split('\n').slice(-3).join('\n'),
            {
              kind: 'error',
              action
            }
          )
        if (unsure) return toast(where + tr('ownUnsure'), { kind: 'error', action })
        toast(where + (said ? tr('ownBackSaid').replace('{n}', String(said)) : tr('ownBackNone')), {
          kind: 'done',
          action
        })
      }),
    []
  )
}

/** The conversation in the screen of its own agent, in the place of the messages and the input. */
export function OwnScreen({
  snapshot,
  thread,
  own,
  split,
  fresh,
  tell,
  browse,
  run,
  theme,
  look,
  setLook
}: {
  snapshot: Snapshot
  thread: Thread
  /** Missing once the CLI has ended, while terminals beside it are still open. */
  own: Snapshot['own']
  split?: Split
  fresh: (count: number) => Promise<number[]>
  tell: (text: string) => void
  browse: (port: number) => void
  run: Run
  theme?: ITheme
  look?: TerminalLook
  setLook: (look: TerminalLook) => void
}) {
  const sid = thread.id
  const count = besideOwn(sid).length + (own ? 1 : 0)
  const waits = snapshot.queue.filter((q) => q.sid === sid).length
  return (
    <section className="ownScreen" aria-label={providerName(thread.provider) + ' CLI'}>
      <header>
        <SquareTerminal />
        <strong>{providerName(thread.provider) + ' CLI'}</strong>
        <span className="clip ownPlace">{folderName(thread.root)}</span>
        <span
          className="ownState"
          data-on={!!own?.working}
          role="status"
          title={tr(!own ? 'ownOver' : own.working ? 'ownWorking' : 'ownIdle')}
        >
          <i />
          <span>{tr(!own ? 'ownOver' : own.working ? 'ownWorking' : 'ownIdle')}</span>
        </span>
        {!!own?.without.length && (
          <span className="ownNote" title={tr('ownWithoutHelp') + ' ' + own.without.join(', ')} tabIndex={0}>
            <Unplug />
            <span className="clip">
              <Counted name="ownWithout" n={own.without.length} />
            </span>
          </span>
        )}
        {waits > 0 && (
          <span className="ownNote" data-kind="waits">
            <span className="clip">
              <Counted name="ownWaits" n={waits} />
            </span>
          </span>
        )}
        <span className="grow" />
        <span className="ownSplits">
          {splitActs.slice(0, 3).map((act) => {
            const Icon = { splitRight: Columns2, splitDown: Rows2, splitFour: Grid2x2 }[act as 'splitRight']
            return (
              <button
                key={act}
                className="iconButton"
                data-id={'own-' + act}
                title={tr(act)}
                disabled={count + (act === 'splitFour' ? 3 : 1) > mostPanes}
                onClick={() => tellSplit(act)}
              >
                <Icon />
              </button>
            )
          })}
        </span>
        {!own && (
          <button data-id="ownAgain" title={tr('ownAgain')} onClick={() => void openOwn(thread, run)}>
            <RotateCw />
            <span>{tr('ownAgain')}</span>
          </button>
        )}
        <button data-id="ownBack" title={tr('ownBackHelp')} onClick={() => void leaveOwn(sid, own, run)}>
          <CornerUpLeft />
          {tr('ownBack')}
        </button>
      </header>
      <SplitTerminals
        key={sid}
        pane={ownPane}
        agent={thread.provider}
        shown
        focused
        change={(update) => changeOwnSplit(sid, update)}
        {...{ sid, split, fresh, tell, browse, theme, look, setLook, run }}
      />
    </section>
  )
}
