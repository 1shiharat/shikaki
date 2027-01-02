import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, PencilLine, RotateCcw } from 'lucide-react'
import { joinConflicts, readConflicts, type Answer, type Piece } from '../../core/git/conflicts'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { Counted } from './counted'
import { AskWords } from './words'

type Conflict = Extract<Piece, { kind: 'conflict' }>
const lines = (text: string) => (text ? text.replace(/\r?\n$/, '').split(/\r?\n/) : [])
const around = 3

/** Decides one place after the other where two sides changed the same lines. */
export function Conflicts({
  sid,
  file,
  run,
  version,
  saved,
  plain
}: {
  sid: number
  file: string
  run: Run
  /** Changes whenever the list of files was read again. */
  version: unknown
  /** The file was written. When nothing is left to decide it was also marked as settled. */
  saved: () => void
  /** Shown when the file cannot be taken apart, for example because one side deleted it. */
  plain: React.ReactNode
}) {
  const [text, setText] = useState<string | null>()
  const [answers, setAnswers] = useState<ReadonlyMap<number, Answer>>(new Map())
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const known = useRef('')
  useEffect(() => {
    let live = true
    void window.shikaki
      .call('read', { sid, file })
      .catch(() => null)
      .then((next) => {
        if (!live) return
        const name = file + '\n' + next
        // What was decided holds as long as the file is the one it was decided for.
        if (known.current !== name) setAnswers(new Map())
        known.current = name
        setText(typeof next === 'string' ? next : null)
      })
    return () => {
      live = false
    }
  }, [sid, file, version])
  const pieces = useMemo(() => (text ? readConflicts(text) : undefined), [text])
  const open = pieces?.flatMap((x, i) => (x.kind === 'conflict' ? [i] : [])) ?? []
  if (text === undefined)
    return (
      <div className="skeletonLines" role="status" aria-label={tr('loading')}>
        <i />
        <i />
        <i />
      </div>
    )
  if (!pieces || !open.length) return <>{plain}</>
  const left = open.filter((i) => !answers.has(i)).length
  const answer = (i: number, value?: Answer) => {
    const next = new Map(answers)
    if (value === undefined) next.delete(i)
    else next.set(i, value)
    setAnswers(next)
    if (value === undefined || typeof value === 'object') return
    const following = open.find((x) => x > i && !next.has(x)) ?? open.find((x) => !next.has(x))
    if (following !== undefined)
      requestAnimationFrame(() => {
        const card = box.current?.querySelector<HTMLElement>(`[data-piece="${following}"]`)
        card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        card?.focus({ preventScroll: true })
      })
  }
  async function save() {
    if (busy || !pieces || text == null) return
    setBusy(true)
    try {
      const body = joinConflicts(pieces, answers)
      if (body !== text && !(await run('save', { sid, file, body, original: text }))) return
      // Git calls a file settled once it is staged.
      if (!left && (await run('stage', { sid, file, staged: false })) === undefined) return
      saved()
    } finally {
      setBusy(false)
    }
  }
  let line = 1
  return (
    <div className="conflicts" ref={box}>
      <div className="conflictList">
        {pieces.map((piece, i) => {
          const from = line
          line += (piece.kind === 'same' ? piece.text : (piece.raw ?? '')).split('\n').length - 1
          if (piece.kind === 'same')
            return (
              <Same key={i} text={piece.text} from={from} first={i === 0} last={i === pieces.length - 1} />
            )
          const before = pieces[i - 1],
            after = pieces[i + 1]
          return (
            <Place
              key={i}
              {...{ sid, run, file, piece }}
              at={i}
              number={open.indexOf(i) + 1}
              total={open.length}
              line={from}
              answer={answers.get(i)}
              decide={(value) => answer(i, value)}
              before={before?.kind === 'same' ? before.text.slice(-1500) : ''}
              after={after?.kind === 'same' ? after.text.slice(0, 1500) : ''}
            />
          )
        })}
      </div>
      <footer className="conflictFoot">
        <span className="grow" role="status">
          {left ? <Counted name="conflictsLeft" n={left} /> : tr('conflictsNone')}
        </span>
        {(['ours', 'theirs'] as const).map((side) => (
          <button
            key={side}
            data-id={'rest-' + side}
            hidden={!left}
            onClick={() => {
              const next = new Map(answers)
              for (const i of open) if (!next.has(i)) next.set(i, side)
              setAnswers(next)
            }}
          >
            {tr(side === 'ours' ? 'restOurs' : 'restTheirs')}
          </button>
        ))}
        <button className="primary" data-id="saveConflicts" disabled={busy || !answers.size} onClick={save}>
          {busy && <i className="spinner" />}
          {tr(left ? 'saveSome' : 'settleFile')}
        </button>
      </footer>
    </div>
  )
}
/** The lines that both sides agree on. Only those beside a conflict are needed to understand it. */
export function Same({
  text,
  from,
  first,
  last
}: {
  text: string
  from: number
  first: boolean
  last: boolean
}) {
  const [all, showAll] = useState(false)
  const list = lines(text)
  const head = first ? 0 : around,
    tail = last ? 0 : around
  const hidden = list.length - head - tail
  const row = (body: string, i: number) => (
    <div className="line" key={i}>
      <span>{from + i}</span>
      <code>{body}</code>
    </div>
  )
  if (all || hidden < 3) return <div className="sameLines">{list.map(row)}</div>
  return (
    <div className="sameLines">
      {list.slice(0, head).map(row)}
      <button className="unfold" onClick={() => showAll(true)}>
        <ChevronDown />
        <Counted name="sameLines" n={hidden} />
      </button>
      {list.slice(list.length - tail).map((x, i) => row(x, list.length - tail + i))}
    </div>
  )
}
export function Place({
  sid,
  run,
  file,
  piece,
  at,
  number,
  total,
  line,
  answer,
  decide,
  before,
  after
}: {
  /** The conversation whose AI may be asked. Without one, people decide alone. */
  sid?: number
  run?: Run
  file: string
  piece: Conflict
  at: number
  number: number
  total: number
  line: number
  answer?: Answer
  decide: (answer?: Answer) => void
  before: string
  after: string
}) {
  const [writing, setWriting] = useState<string>()
  const [why, setWhy] = useState('')
  const [based, showBase] = useState(false)
  const said = answer === undefined ? undefined : joinConflicts([piece], new Map([[0, answer]]))
  const begin = (text: string, reason = '') => {
    setWhy(reason)
    setWriting(text)
  }
  const both = joinConflicts([piece], new Map([[0, 'both' as const]]))
  return (
    <section
      className="conflictPlace"
      tabIndex={-1}
      data-piece={at}
      data-answer={answer === undefined ? undefined : typeof answer === 'object' ? 'text' : answer}
      aria-label={`${tr('conflict')} ${number} / ${total}`}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return
        const side = ({ 1: 'ours', 2: 'theirs', 3: 'both' } as const)[e.key as '1' | '2' | '3']
        if (!side) return
        e.preventDefault()
        decide(side)
      }}
    >
      <header>
        <b>
          {number} / {total}
        </b>
        <small>
          {tr('line')} {line}
        </small>
        <span className="grow" />
        {said === undefined ? (
          writing === undefined && (
            <>
              <button data-side="ours" title={tr('ours') + ' · 1'} onClick={() => decide('ours')}>
                {tr('takeOurs')}
              </button>
              <button data-side="theirs" title={tr('theirs') + ' · 2'} onClick={() => decide('theirs')}>
                {tr('takeOther')}
              </button>
              <button data-side="both" title={tr('takeBoth') + ' · 3'} onClick={() => decide('both')}>
                {tr('takeBoth')}
              </button>
              <button
                className="iconButton"
                data-id="writeConflict"
                title={tr('writeIt')}
                onClick={() => begin(both)}
              >
                <PencilLine />
              </button>
              {sid && run && (
                <AskWords
                  {...{ sid, run }}
                  title={tr('askConflict')}
                  about={() => ({
                    kind: 'conflict',
                    file,
                    before,
                    after,
                    ours: piece.ours.slice(0, 20000),
                    theirs: piece.theirs.slice(0, 20000),
                    ...(piece.base !== undefined && { base: piece.base.slice(0, 20000) })
                  })}
                  done={(words) => begin(words.body, words.title)}
                />
              )}
            </>
          )
        ) : (
          <button className="quietButton" data-id="undecide" onClick={() => decide(undefined)}>
            <RotateCcw />
            {tr('chooseAgain')}
          </button>
        )}
      </header>
      {writing !== undefined ? (
        <form
          className="conflictText"
          onSubmit={(e) => {
            e.preventDefault()
            const end = (piece.ours || piece.theirs).endsWith('\n')
            decide({
              text: writing && end && !writing.endsWith('\n') ? writing + (piece.newline ?? '\n') : writing
            })
            setWriting(undefined)
          }}
        >
          {why && <p>{why}</p>}
          <textarea
            autoFocus
            spellCheck={false}
            aria-label={tr('writeIt')}
            value={writing}
            onChange={(e) => setWriting(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setWriting(undefined)
              }
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <div className="row">
            <button type="button" onClick={() => setWriting(undefined)}>
              {tr('cancelChoice')}
            </button>
            <button className="primary" data-id="useText">
              {tr('useThis')}
            </button>
          </div>
        </form>
      ) : said !== undefined ? (
        <pre className="conflictSaid">{said || <i>{tr('nothingKept')}</i>}</pre>
      ) : (
        <>
          <div className="conflictSides">
            {(['ours', 'theirs'] as const).map((side) => (
              <button key={side} className="conflictSide" data-from={side} onClick={() => decide(side)}>
                <small className="clip">
                  {tr(side === 'ours' ? 'sideOurs' : 'sideTheirs')} ·{' '}
                  {side === 'ours' ? piece.oursName : piece.theirsName}
                </small>
                <code>{piece[side] || <i>{tr('nothingKept')}</i>}</code>
              </button>
            ))}
          </div>
          {piece.base !== undefined && (
            <div className="conflictBase">
              <button className="quietButton" aria-expanded={based} onClick={() => showBase(!based)}>
                <ChevronRight className="chevron" />
                {tr('sideBase')}
              </button>
              {based && <pre>{piece.base || <i>{tr('nothingKept')}</i>}</pre>}
            </div>
          )}
        </>
      )}
    </section>
  )
}
