import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Columns2, MessageSquarePlus, Minus, Plus, Space, UnfoldVertical } from 'lucide-react'
import { inlineChanges, pairLines, type Span } from '../../core/text/inline'
import { diffLines, type Line } from '../../shared/review'
import type { LineNote } from '../../shared/reviews'
import { tr } from '../i18n'
import { Counted } from './counted'
import { gapsOf, type Gap } from './gaps'

function marked(raw: string, spans?: Span[]) {
  if (!spans?.length) return raw
  const parts: React.ReactNode[] = [raw[0]]
  let at = 0
  const text = raw.slice(1)
  for (const [start, end] of spans) {
    parts.push(text.slice(at, start), <mark key={start}>{text.slice(start, end)}</mark>)
    at = end
  }
  return [...parts, text.slice(at)]
}
const kindOf = (line: Line) =>
  line.left != null && line.right == null
    ? 'remove'
    : line.right != null && line.left == null
      ? 'add'
      : 'same'
/** Compares each pair of replaced lines once, and only when one of them comes into view. */
function useWords(lines: Line[]) {
  return useMemo(() => {
    const pairs = pairLines(lines.map((line) => ({ kind: kindOf(line) })))
    const known = new Map<Line, Span[]>()
    return (line: Line) => {
      const at = pairs.get(line.index - 1)
      if (at === undefined) return
      const ready = known.get(line)
      if (ready) return ready
      const other = lines[at]
      const [old, fresh] = line.left != null ? [line, other] : [other, line]
      const { before, after } = inlineChanges(old.raw.slice(1), fresh.raw.slice(1))
      known.set(old, before)
      known.set(fresh, after)
      return known.get(line)
    }
  }, [lines])
}
type Row = { a?: Line; b?: Line; gap?: Gap }
/** How many lines open at once. A few more than that open together. */
const step = 20
export function Patch({
  text,
  apply,
  name,
  annotate,
  reverse,
  remark,
  remarks,
  whole,
  calm,
  setCalm,
  actions
}: {
  /** Keeps a note for the people who read the pull request. */
  remark?: (note: LineNote) => void
  /** The notes that were kept, by file, side and line. */
  remarks?: LineNote[]
  /** The same patch with every line of one file, so that what lies between the changes can open. */
  whole?: (file: string) => Promise<string | undefined>
  /** Whether changes of spaces are left out, and how to change that. */
  calm?: boolean
  setCalm?: (calm: boolean) => void
  actions?: React.ReactNode
  text: string
  name: string
  apply?: (row: Line) => void
  reverse: boolean
  /** Takes a quote of some lines into the conversation. Without it the lines can only be read. */
  annotate?: (text: string) => void
}) {
  const [split, setSplit] = useState(false),
    [line, setLine] = useState<Line>(),
    [start, setStart] = useState<Line>(),
    [note, setNote] = useState('')
  const [opened, setOpened] = useState<ReadonlyMap<string, number>>(new Map())
  const [full, setFull] = useState<ReadonlyMap<string, Map<number, Line>>>(new Map())
  const ref = useRef<HTMLDivElement>(null)
  const current = useRef(text)
  current.current = text
  const lines = useMemo(() => diffLines(text), [text])
  const wordsOf = useWords(lines)
  const rows = useMemo(() => {
    const src = lines,
      out: Row[] = []
    const gaps = whole ? gapsOf(lines) : undefined
    const between = (gap?: Gap) => {
      if (!gap) return
      const known = full.get(gap.file)
      const to = known ? Math.min(gap.to, Math.max(0, ...known.keys())) : gap.to
      const shown = known ? (opened.get(gap.key) ?? 0) : 0
      const tail = gap.to === Infinity
      const size = to - gap.from + 1
      if (size <= 0) return
      const row = (n: number) => {
        const a = known?.get(n)
        if (a) out.push({ a, b: a })
      }
      const rest = size - shown
      if (tail) for (let n = gap.from; n <= Math.min(to, gap.from + shown - 1); n++) row(n)
      if (rest > 0) out.push({ gap: { ...gap, to } })
      if (!tail) for (let n = Math.max(gap.from, to - shown + 1); n <= to; n++) row(n)
    }
    for (let i = 0; i < src.length; i++) {
      const a = src[i]
      between(gaps?.before.get(i))
      const from = i
      if (
        a.raw.startsWith('index ') ||
        (a.left == null && a.right == null && (a.raw.startsWith('--- ') || a.raw.startsWith('+++ '))) ||
        (a.raw.startsWith('diff ') && name)
      )
        continue
      if (!split || (a.left != null && a.right != null) || (a.left == null && a.right == null))
        out.push({ a, b: a })
      else {
        const left: Line[] = [],
          right: Line[] = []
        while (src[i]?.left != null && src[i].right == null) left.push(src[i++])
        while (src[i]?.right != null && src[i].left == null) right.push(src[i++])
        i--
        for (let j = 0; j < Math.max(left.length, right.length); j++) out.push({ a: left[j], b: right[j] })
      }
      for (let at = from; at <= i; at++) between(gaps?.after.get(at))
    }
    return out
  }, [lines, split, name, opened, full, !whole])
  const list = useVirtualizer({
    count: rows.length,
    estimateSize: () => 25,
    getScrollElement: () => ref.current,
    overscan: 10
  })
  useEffect(() => {
    setLine(undefined)
    setStart(undefined)
    setOpened(new Map())
    setFull(new Map())
    if (ref.current) ref.current.scrollTop = 0
  }, [text])
  async function open(gap: Gap) {
    let known = full.get(gap.file)
    if (!known) {
      const from = text
      const all = await whole?.(gap.file)
      if (all === undefined || current.current !== from) return
      // Only what did not change is taken over. The rest stands in the patch already.
      known = new Map(
        diffLines(all).flatMap((x) =>
          x.left != null && x.right != null ? [[x.right, { ...x, index: 0 }]] : []
        )
      )
      setFull((old) => new Map(old).set(gap.file, known!))
    }
    const to = gap.to === Infinity ? Math.max(0, ...known.keys()) : gap.to
    const size = to - gap.from + 1
    setOpened((old) => {
      const now = old.get(gap.key) ?? 0
      const rest = size - now
      return new Map(old).set(gap.key, rest <= step * 1.5 ? size : now + step)
    })
  }
  /** A stretch of lines can only be on one side of one file. */
  const range =
    start && line && start.file === line.file && sideOf(start) === sideOf(line) ? start : undefined
  const first = range && numberOf(range) < numberOf(line!) ? range : line
  const until = range && numberOf(range) > numberOf(line!) ? range : line
  function quote() {
    if (!line || !first || !until) return
    const from = first === until ? '' : numberOf(first) + '–'
    const said =
      first === until
        ? line.raw
        : lines
            .filter(
              (x) =>
                x.file === line.file &&
                (x.left != null || x.right != null) &&
                (sideOf(line) === 'RIGHT' ? x.right : x.left)! >= numberOf(first) &&
                (sideOf(line) === 'RIGHT' ? x.right : x.left)! <= numberOf(until)
            )
            .map((x) => x.raw)
            .join('\n')
    annotate?.((name || line.file) + ' L' + from + numberOf(until) + '\n' + said + '\n' + note)
    finish()
  }
  function finish() {
    setLine(undefined)
    setStart(undefined)
    setNote('')
  }
  function keep() {
    if (!line || !first || !until || !note.trim()) return
    remark?.({
      file: line.file,
      line: numberOf(until),
      ...(first !== until && { start: numberOf(first) }),
      side: sideOf(line),
      body: note.trim()
    })
    finish()
  }
  const within = (row: Line) =>
    !!first &&
    !!until &&
    row.file === first.file &&
    row.index > 0 &&
    row.index >= Math.min(first.index, until.index) &&
    row.index <= Math.max(first.index, until.index)
  function cell(row?: Line, right = false) {
    if (!row) return <div className="line blank" />
    const { raw, left: r, right: s } = row,
      changed = (r != null) !== (s != null),
      hunk = raw.startsWith('@@ ')
    const noted =
      remarks?.some(
        (x) => x.file === row.file && x.side === sideOf(row) && x.line === numberOf(row) && row.index > 0
      ) && !hunk
    return (
      <div
        className={'line ' + (hunk ? 'hunk' : changed ? (r != null ? 'minus' : 'plus') : 'context')}
        data-picked={!hunk && within(row)}
        data-noted={noted}
      >
        {apply && (changed || hunk) ? (
          <button title={tr(reverse ? 'unstage' : 'stage')} onClick={() => apply(row)}>
            {reverse ? <Minus /> : <Plus />}
          </button>
        ) : (
          <span style={{ width: 23 }} />
        )}
        {(!split || !right) && <span>{r}</span>}
        {(!split || right) && <span>{s}</span>}
        {annotate && !hunk && (r != null || s != null) && (
          <button
            title={tr('note') + (remark ? ' · ' + tr('noteRange') : '')}
            data-id="noteLine"
            onClick={(e) => {
              if (e.shiftKey && line) return setStart(row)
              setStart(undefined)
              setLine(row)
            }}
          >
            <MessageSquarePlus />
          </button>
        )}
        <code>{changed ? marked(raw, wordsOf(row)) : raw}</code>
      </div>
    )
  }
  return (
    <>
      <div className="paneBar">
        <b className="clip grow" title={name}>
          {name || tr('diff')}
        </b>
        {actions}
        {setCalm && (
          <button
            data-id="calm"
            title={tr('ignoreSpaces')}
            aria-pressed={calm}
            className={calm ? 'on' : ''}
            onClick={() => setCalm(!calm)}
          >
            <Space />
          </button>
        )}
        <button
          data-id="layout"
          title={tr('sideBySide')}
          aria-pressed={split}
          className={split ? 'on' : ''}
          onClick={() => setSplit(!split)}
        >
          <Columns2 />
        </button>
      </div>
      {line && first && until && (
        <form
          className="lineNote"
          onSubmit={(e) => {
            e.preventDefault()
            if (remark && note.trim()) keep()
            else quote()
          }}
        >
          <small className="clip">
            {(name || line.file) + ' · '}
            {first === until ? numberOf(line) : `${numberOf(first)}–${numberOf(until)}`}
          </small>
          <textarea
            autoFocus
            rows={1}
            maxLength={20000}
            aria-label={tr('noteHere')}
            placeholder={tr('noteHere')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                finish()
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <button type="button" onClick={quote}>
            {tr('note')}
          </button>
          {remark && (
            <button className="primary" data-id="reviewNote" disabled={!note.trim()}>
              {tr('keepNote')}
            </button>
          )}
        </form>
      )}
      <div ref={ref} className={'patch ' + (split ? 'split' : '')}>
        <div style={{ height: list.getTotalSize() }}>
          {list.getVirtualItems().map(({ index, start }) => {
            const { a, b, gap } = rows[index]
            return (
              <div
                data-index={index}
                ref={list.measureElement}
                style={{ position: 'absolute', top: start, display: 'flex', width: '100%' }}
                key={index}
              >
                {gap ? (
                  <button className="unfold" data-id="unfold" onClick={() => void open(gap)}>
                    <UnfoldVertical />
                    {gap.to === Infinity ? (
                      tr('sameRest')
                    ) : (
                      <Counted
                        name="sameLines"
                        n={gap.to - gap.from + 1 - (full.has(gap.file) ? (opened.get(gap.key) ?? 0) : 0)}
                      />
                    )}
                  </button>
                ) : split && a?.raw.startsWith('@@ ') ? (
                  cell(a)
                ) : (
                  <>
                    {cell(a)}
                    {split && cell(b, true)}
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}
const sideOf = (line: Line) => (line.right != null ? ('RIGHT' as const) : ('LEFT' as const))
const numberOf = (line: Line) => line.right ?? line.left ?? line.index
