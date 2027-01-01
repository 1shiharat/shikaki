import { useEffect, useState } from 'react'
import { ChevronRight, Copy, MessageSquareText, SquareTerminal, Trash2 } from 'lucide-react'
import { taskOf } from '../../core/work/commands'
import type { KeptScreens } from '../../shared/ipc'
import type { Run } from '../../shared/model'
import { fmt, tr } from '../i18n'
import { Switch } from '../settings/parts'
import { verify } from '../shell/controls'
import { Modal } from '../shell/modal'
import { commandLook } from '../work/commands'
import { paneName } from './terminalNews'

/** Whether the output of terminals is kept. What was kept goes when it is turned off. */
export function KeepSwitch({ on, run, change }: { on: boolean; run: Run; change: (on: boolean) => void }) {
  return (
    <Switch
      id="keepScreens"
      label={tr('termKeep')}
      help={tr('termKeepHelp')}
      checked={on}
      change={async (next) => {
        if (!next && !(await verify(tr('termKeepOff'), true, tr('turnOff'), undefined, true))) return
        const now = await run('keepScreens', { on: next })
        if (now !== undefined) change(now)
      }}
    />
  )
}
/** What the terminals of a conversation showed before they ended, to be read and passed on. */
export function PastScreens({
  sid,
  pane,
  run,
  close,
  tell
}: {
  sid: number
  /** The terminal it was opened from. What it showed last is open. */
  pane: number
  run: Run
  close: () => void
  tell: (text: string) => void
}) {
  const [kept, setKept] = useState<KeptScreens>()
  const [open, setOpen] = useState<string>()
  const load = () =>
    void run('screens', { sid }).then((x) => {
      if (!x) return close()
      setKept(x)
      setOpen((old) => old ?? (x.list.find((y) => y.pane === pane) ?? x.list[0])?.id)
    })
  useEffect(load, [sid])
  return (
    <Modal title={tr('termPast')} close={close} wide id="pastScreens">
      {!kept && <i className="spinner" />}
      {kept && (
        <div className="pastScreens">
          <div className="groupBody">
            <KeepSwitch on={kept.on} run={run} change={load} />
          </div>
          {!kept.list.length && <p className="quiet">{tr(kept.on ? 'termPastNone' : 'termPastOff')}</p>}
          {kept.list.length > 0 && (
            <ul>
              {kept.list.map((x) => {
                const task = taskOf(x.pane)
                const Icon = task ? commandLook[task].Icon : SquareTerminal
                const shown = open === x.id
                return (
                  <li key={x.id}>
                    <header>
                      <button aria-expanded={shown} onClick={() => setOpen(shown ? '' : x.id)}>
                        <ChevronRight />
                        <Icon />
                        <b>{paneName(x.pane, x.agent)}</b>
                        <small className="tabular">{fmt(x.at)}</small>
                      </button>
                      <button
                        className="iconButton"
                        title={tr('termTell')}
                        data-id="tellPast"
                        onClick={() => {
                          tell(x.text)
                          close()
                        }}
                      >
                        <MessageSquareText />
                      </button>
                      <button
                        className="iconButton"
                        title={tr('copy')}
                        onClick={() => void run('copy', { code: x.text })}
                      >
                        <Copy />
                      </button>
                    </header>
                    {shown && (
                      <pre tabIndex={0} aria-label={paneName(x.pane, x.agent)}>
                        {x.text}
                      </pre>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {kept.list.length > 0 && (
            <footer className="modalFoot">
              <span className="grow" />
              <button
                className="quietButton"
                data-id="dropScreens"
                onClick={async () => {
                  if (!(await verify(tr('termPastDrop'), true, tr('dropMark'), undefined, true))) return
                  const next = await run('dropScreens', { sid })
                  if (next) setKept(next)
                }}
              >
                <Trash2 />
                {tr('termPastClear')}
              </button>
            </footer>
          )}
        </div>
      )}
    </Modal>
  )
}
