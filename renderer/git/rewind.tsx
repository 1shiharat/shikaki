import { useEffect, useRef, useState } from 'react'
import { FilePlus2, FileX2, History, TriangleAlert, Undo2 } from 'lucide-react'
import type { RewindAction, RewindPlan, Run, Turn } from '../../shared/model'
import { tr } from '../i18n'
import { toast } from '../shell/toast'

const icons = { restore: Undo2, create: FilePlus2, delete: FileX2 }
const names: Record<RewindAction['action'], string> = {
  restore: 'rewindRestore',
  create: 'rewindCreate',
  delete: 'rewindDelete'
}
/** Panes that show the folder read it again when they hear this. */
export const folderChanged = 'folderChanged'
export const announce = () => document.dispatchEvent(new Event(folderChanged))

/** Shows exactly which files would change before anything does, and offers the way back afterwards. */
export function Rewind({ sid, turn, run, close }: { sid: number; turn: Turn; run: Run; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [plan, setPlan] = useState<RewindPlan>()
  const [busy, wait] = useState(false)
  useEffect(() => {
    const dialog = box.current!
    dialog.showModal()
    let gone = false
    void run('rewindPlan', { sid, message: turn.message }).then((value) => {
      if (gone) return
      if (value) setPlan(value)
      else close()
    })
    return () => {
      gone = true
      dialog.close()
    }
  }, [])
  async function apply() {
    if (!plan) return
    wait(true)
    const done = await run('rewind', { sid, token: plan.token })
    wait(false)
    close()
    announce()
    if (!done) return
    toast(tr('rewound'), {
      kind: 'done',
      action: {
        label: tr('rewindUndo'),
        run: () =>
          void run('undoRewind', { sid, token: done.undo }).then((ok) => {
            announce()
            if (ok) toast(tr('rewindUndone'), { kind: 'done' })
          })
      }
    })
  }
  const later = new Set(plan?.later)
  const notes = plan && [
    later.size > 0 && tr('rewindLater'),
    turn.shared && tr('rewindShared'),
    plan.committed && tr('rewindCommitted'),
    plan.skipped > 0 && tr('rewindSkipped')
  ]
  return (
    <dialog
      ref={box}
      className="approval rewind"
      aria-label={tr('rewind')}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close()
      }}
    >
      <header>
        <span className="settingIcon">
          <History />
        </span>
        <div>
          <h2>{tr('rewind')}</h2>
          <small>{tr('rewindHelp')}</small>
        </div>
      </header>
      {!plan ? (
        <div className="rewindWait" role="status">
          <i className="spinner" />
          {tr('rewindReading')}
        </div>
      ) : !plan.files.length ? (
        <p className="groupEmpty">{tr('rewindSame')}</p>
      ) : (
        <>
          <ul className="rewindFiles">
            {plan.files.map(({ file, action }) => {
              const Icon = icons[action]
              return (
                <li key={file} data-action={action}>
                  <Icon />
                  <span className="clip" title={file}>
                    {file}
                  </span>
                  {later.has(file) && <em>{tr('rewindEdited')}</em>}
                  <small>{tr(names[action])}</small>
                </li>
              )
            })}
          </ul>
          {notes?.some(Boolean) && (
            <div className="notice">
              <TriangleAlert />
              <div>
                {notes.filter(Boolean).map((text, i) => (
                  <p key={i}>{text}</p>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      <footer>
        <button disabled={busy} onClick={close}>
          {tr(plan && !plan.files.length ? 'close' : 'cancelChoice')}
        </button>
        {!!plan?.files.length && (
          <button className="primary" data-id="applyRewind" autoFocus disabled={busy} onClick={apply}>
            {busy ? <i className="spinner" /> : <Undo2 />}
            {tr('rewindApply')} · {plan.files.length}
          </button>
        )}
      </footer>
    </dialog>
  )
}
