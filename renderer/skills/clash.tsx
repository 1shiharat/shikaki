import { useEffect, useMemo, useRef, useState } from 'react'
import { joinConflicts, readConflicts, type Answer } from '../../core/git/conflicts'
import type { SkillEntry } from '../../core/skills/paths'
import type { Draft } from '../../core/skills/tree'
import type { SkillClash } from '../../shared/skills'
import { bytes, tr } from '../i18n'
import { Counted } from '../git/counted'
import { Place, Same } from '../git/conflicts'
import { verify } from '../shell/controls'
import { Modal } from '../shell/modal'
import { textOf } from './draft'

export type Sides = { ours: string; theirs: string }
type Settled =
  { kind: 'side'; side: 'ours' | 'theirs' } | { kind: 'text'; answers: ReadonlyMap<number, Answer> }

/**
 * Both sides changed the same place. Nothing is chosen for the person: every place waits for an answer, and until
 * then the skill stays as it was.
 */
export function ClashDialog({
  clashes,
  sides,
  done,
  close
}: {
  clashes: SkillClash[]
  /** What the two sides are, in words. */
  sides: Sides
  /** Gets what was decided for each file. Nothing for a file means that it goes. */
  done: (files: { path: string; file?: Draft }[]) => Promise<boolean>
  close: () => void
}) {
  const [settled, settle] = useState<ReadonlyMap<string, Settled>>(new Map())
  const [at, show] = useState(clashes[0].path)
  const [busy, wait] = useState(false)
  const pieces = useMemo(
    () => new Map(clashes.map((x) => [x.path, x.text === undefined ? undefined : readConflicts(x.text)])),
    [clashes]
  )
  const openIn = (x: SkillClash) => {
    const answer = settled.get(x.path)
    const places = pieces.get(x.path)?.filter((y) => y.kind === 'conflict').length ?? 1
    return !answer ? places : answer.kind === 'side' ? 0 : places - answer.answers.size
  }
  const left = clashes.reduce((sum, x) => sum + openIn(x), 0)
  const clash = clashes.find((x) => x.path === at)!
  const put = (path: string, value: Settled) => settle((old) => new Map(old).set(path, value))
  async function finish() {
    wait(true)
    const files = clashes.map((x) => {
      const answer = settled.get(x.path)!
      if (answer.kind === 'side') return { path: x.path, file: x[answer.side] }
      const program = x.program ?? (x.ours ?? x.theirs)?.program ?? false
      return {
        path: x.path,
        file: { path: x.path, text: joinConflicts(pieces.get(x.path)!, answer.answers), program }
      }
    })
    const ok = await done(files)
    wait(false)
    if (ok) close()
  }
  /** What was decided already is not thrown away by a slip. */
  async function giveUp() {
    if (settled.size && !(await verify(tr('leaveTyped'), true, tr('leaveIt'), tr('keepWriting'), true)))
      return
    close()
  }
  return (
    <Modal title={tr('skillClash')} busy={busy} wide id="skillClash" close={() => void giveUp()}>
      <div className="dialogForm">
        <p>{tr('skillClashHelp')}</p>
        {clashes.length > 1 && (
          <div className="chips" role="group" aria-label={tr('files')}>
            {clashes.map((x) => (
              <button key={x.path} aria-pressed={x.path === at} onClick={() => show(x.path)}>
                <span className="clip">{x.path}</span>
                <small>{openIn(x) || '✓'}</small>
              </button>
            ))}
          </div>
        )}
        {clash.text !== undefined && pieces.get(at) ? (
          <TextClash
            key={at}
            path={at}
            pieces={pieces.get(at)!}
            answers={(() => {
              const now = settled.get(at)
              return now?.kind === 'text' ? now.answers : none
            })()}
            change={(answers) => put(at, { kind: 'text', answers })}
          />
        ) : (
          <div className="skillSides" role="radiogroup" aria-label={at}>
            {(['ours', 'theirs'] as const).map((side) => {
              const now = settled.get(at)
              return (
                <button
                  key={side}
                  role="radio"
                  data-side={side}
                  aria-checked={now?.kind === 'side' && now.side === side}
                  onClick={() => put(at, { kind: 'side', side })}
                >
                  <b>{sides[side]}</b>
                  <SideOf entry={clash[side]} />
                </button>
              )
            })}
          </div>
        )}
        <footer className="modalFoot">
          <span className="grow" role="status">
            {left ? <Counted name="conflictsLeft" n={left} /> : tr('conflictsNone')}
          </span>
          <button type="button" data-id="leaveClash" onClick={() => void giveUp()} disabled={busy}>
            {tr('cancelChoice')}
          </button>
          <button
            type="button"
            className="primary"
            data-id="settleClash"
            disabled={busy || left > 0}
            title={left ? tr('skillClashLeft') : undefined}
            onClick={() => void finish()}
          >
            {busy && <i className="spinner" />}
            {tr('skillClashDone')}
          </button>
        </footer>
      </div>
    </Modal>
  )
}
const none: ReadonlyMap<number, Answer> = new Map()
/** A whole file, where its lines cannot be put beside each other. */
function SideOf({ entry }: { entry?: SkillEntry }) {
  const [text, setText] = useState<string>()
  useEffect(() => {
    let live = true
    void textOf(entry).then((x) => live && setText(x))
    return () => {
      live = false
    }
  }, [entry])
  if (!entry) return <i>{tr('skillSideGone')}</i>
  return (
    <>
      <small>{bytes(entry.size)}</small>
      {text !== undefined && <code>{text.length > 1200 ? text.slice(0, 1200) + ' …' : text}</code>}
    </>
  )
}
function TextClash({
  path,
  pieces,
  answers,
  change
}: {
  path: string
  pieces: NonNullable<ReturnType<typeof readConflicts>>
  answers: ReadonlyMap<number, Answer>
  change: (answers: ReadonlyMap<number, Answer>) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const open = pieces.flatMap((x, i) => (x.kind === 'conflict' ? [i] : []))
  const answer = (i: number, value?: Answer) => {
    const next = new Map(answers)
    if (value === undefined) next.delete(i)
    else next.set(i, value)
    change(next)
    if (value === undefined || typeof value === 'object') return
    const following = open.find((x) => x > i && !next.has(x)) ?? open.find((x) => !next.has(x))
    if (following !== undefined)
      requestAnimationFrame(() => {
        const card = box.current?.querySelector<HTMLElement>(`[data-piece="${following}"]`)
        card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        card?.focus({ preventScroll: true })
      })
  }
  let line = 1
  return (
    <div className="conflictList skillConflicts" ref={box}>
      {pieces.map((piece, i) => {
        const from = line
        // The marks are not in any file, so the lines are counted as they stand on the own side.
        line += (piece.kind === 'same' ? piece.text : piece.ours).split('\n').length - 1
        if (piece.kind === 'same')
          return <Same key={i} text={piece.text} from={from} first={i === 0} last={i === pieces.length - 1} />
        return (
          <Place
            key={i}
            file={path}
            piece={piece}
            at={i}
            number={open.indexOf(i) + 1}
            total={open.length}
            line={from}
            answer={answers.get(i)}
            decide={(value) => answer(i, value)}
            before=""
            after=""
          />
        )
      })}
    </div>
  )
}
