import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import {
  addColumn,
  addRow,
  columnName,
  readBlock,
  removeColumn,
  removeRow,
  setBlock,
  sortRows,
  tableLimits,
  totals,
  writeBlock,
  type Table
} from '../../core/text/csv'
import { fenced } from '../../core/text/terminal'
import { locale, tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'

const tall = 28
const lettersTall = 24
const mac = navigator.platform.startsWith('Mac')
type Spot = { row: number; column: number }
type Area = { from: Spot; to: Spot }
const clamp = (n: number, most: number) => Math.max(0, Math.min(most, n))
const widthOf = (value: string) => {
  let wide = 0
  for (const x of value.slice(0, 60)) wide += x > '\u2e7f' ? 13.5 : 7.4
  return wide
}
/** As wide as what stands in the first rows, within reason. */
function fitting(table: Table, column: number, most = 300) {
  let wide = 0
  for (const row of table.rows.slice(0, 200)) wide = Math.max(wide, widthOf(row.cells[column]?.value ?? ''))
  return Math.round(Math.max(72, Math.min(most, wide + 24)))
}
const fit = (table: Table) => Array.from({ length: Math.max(1, table.width) }, (_, i) => fitting(table, i))
/** A table that is read and changed cell by cell. Without a way to change it, it is only read. */
export function Grid({
  table,
  name,
  change,
  step,
  annotate
}: {
  table: Table
  /** What it is called where something of it is handed on. */
  name: string
  change?: (next: Table) => void
  step?: (direction: 'back' | 'forth') => void
  annotate: (text: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const over = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const rows = Math.max(1, table.rows.length)
  const columns = Math.max(1, table.width)
  const [sizes, setSizes] = useState(() => fit(table))
  const widths = sizes.length === columns ? sizes : fit(table)
  const [area, setArea] = useState<Area>({ from: { row: 0, column: 0 }, to: { row: 0, column: 0 } })
  const [draft, setDraft] = useState<string>()
  const [query, setQuery] = useState('')
  const [view, look] = useState({ top: 0, left: 0, width: 800, height: 600 })
  const numbers = Math.max(44, String(rows).length * 8 + 20)
  const lefts = useMemo(() => {
    const out = [numbers]
    for (const x of widths) out.push(out.at(-1)! + x)
    return out
  }, [widths, numbers])
  /** The letters and the first row stay in sight. */
  const head = lettersTall + tall
  const active = {
    row: clamp(area.from.row, rows - 1),
    column: clamp(area.from.column, columns - 1)
  }
  const end = { row: clamp(area.to.row, rows - 1), column: clamp(area.to.column, columns - 1) }
  const [top, bottom] = [Math.min(active.row, end.row), Math.max(active.row, end.row)]
  const [first, last] = [Math.min(active.column, end.column), Math.max(active.column, end.column)]
  const many = top !== bottom || first !== last
  const value = (row: number, column: number) => table.rows[row]?.cells[column]?.value ?? ''
  useLayoutEffect(() => {
    if (sizes !== widths) setSizes(widths)
  })
  useLayoutEffect(() => {
    const el = box.current!
    let frame = 0
    const read = () => {
      frame = 0
      look({ top: el.scrollTop, left: el.scrollLeft, width: el.clientWidth, height: el.clientHeight })
    }
    const soon = () => {
      frame ||= requestAnimationFrame(read)
    }
    read()
    const watch = new ResizeObserver(soon)
    watch.observe(el)
    el.addEventListener('scroll', soon, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      el.removeEventListener('scroll', soon)
    }
  }, [])
  function reveal({ row, column }: Spot) {
    const el = box.current!
    if (row > 0) {
      const y = head + (row - 1) * tall
      if (y < el.scrollTop + head) el.scrollTop = y - head
      else if (y + tall > el.scrollTop + el.clientHeight) el.scrollTop = y + tall - el.clientHeight
    }
    const [x, right] = [lefts[column], lefts[column + 1]]
    if (x < el.scrollLeft + numbers) el.scrollLeft = x - numbers
    else if (right > el.scrollLeft + el.clientWidth)
      el.scrollLeft = Math.min(x - numbers, right - el.clientWidth)
  }
  function choose(from: Spot, to = from, show = to) {
    setArea({ from, to })
    reveal({ row: clamp(show.row, rows - 1), column: clamp(show.column, columns - 1) })
  }
  /** What is being written becomes part of the table. */
  const settle = () => {
    if (draft === undefined) return
    setDraft(undefined)
    if (draft !== value(active.row, active.column)) put(active, [[draft]])
  }
  const latest = useRef(settle)
  latest.current = settle
  useEffect(() => {
    const now = () => latest.current()
    window.addEventListener('beforeunload', now, true)
    return () => {
      window.removeEventListener('beforeunload', now, true)
      now()
    }
  }, [])
  function put(at: Spot, values: string[][]) {
    const next = setBlock(table, at.row, at.column, values)
    if (next) change?.(next)
    else toast(tr('tableFull'), { kind: 'error' })
    return !!next
  }
  const chosen = () =>
    Array.from({ length: bottom - top + 1 }, (_, i) =>
      Array.from({ length: last - first + 1 }, (_, j) => value(top + i, first + j))
    )
  const wipe = () =>
    put(
      { row: top, column: first },
      chosen().map((x) => x.map(() => ''))
    )
  /** To the end of what is filled, or to where something begins again. */
  function edge(from: Spot, down: number, right: number): Spot {
    let { row, column } = from
    const more = () => row + down >= 0 && row + down < rows && column + right >= 0 && column + right < columns
    const filled = () => !!value(row + down, column + right)
    const along = more() && !!value(row, column) && filled()
    while (more() && (along ? filled() : true)) {
      row += down
      column += right
      if (!along && value(row, column)) break
    }
    return { row, column }
  }
  /** Which cell a point is over. The letters and the numbers stand for a whole column and a whole row. */
  function under(x: number, y: number) {
    const el = box.current!
    const at = el.getBoundingClientRect()
    const [across, down] = [x - at.left, y - at.top]
    const from = down < head ? 0 : Math.floor((down - head + el.scrollTop) / tall) + 1
    const left = Math.max(numbers, across) + el.scrollLeft
    const column = lefts.findIndex((_, i) => i < columns && left < lefts[i + 1])
    return {
      row: clamp(from, rows - 1),
      column: column < 0 ? columns - 1 : column,
      whole:
        down < lettersTall
          ? across < numbers
            ? ('all' as const)
            : ('column' as const)
          : across < numbers
            ? ('row' as const)
            : undefined
    }
  }
  const areaOf = (start: ReturnType<typeof under>, to: Spot): Area =>
    start.whole === 'all'
      ? { from: { row: 0, column: 0 }, to: { row: rows - 1, column: columns - 1 } }
      : start.whole === 'column'
        ? { from: { row: 0, column: start.column }, to: { row: rows - 1, column: to.column } }
        : start.whole === 'row'
          ? { from: { row: start.row, column: 0 }, to: { row: to.row, column: columns - 1 } }
          : { from: start, to }
  function press(e: React.PointerEvent) {
    if (e.button || (e.target as Element).closest('.gridGrip')) return
    // A click on its scroll bars is not a click on a cell.
    const el = box.current!
    const at = el.getBoundingClientRect()
    if (e.clientX - at.left > el.clientWidth || e.clientY - at.top > el.clientHeight) return
    e.preventDefault()
    settle()
    input.current?.focus()
    const hit = under(e.clientX, e.clientY)
    const start = e.shiftKey ? { ...active, whole: undefined } : hit
    const go = (to: Spot) => {
      const next = areaOf(start, to)
      setArea(next)
      if (!start.whole) reveal(to)
    }
    go(hit)
    const move = (x: PointerEvent) => go(under(x.clientX, x.clientY))
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }
  function resize(e: React.PointerEvent, column: number) {
    if (e.button) return
    e.preventDefault()
    e.stopPropagation()
    const from = e.clientX
    const was = widths[column]
    const move = (x: PointerEvent) =>
      setSizes(
        widths.map((y, i) => (i === column ? Math.round(clamp(was + x.clientX - from - 40, 760) + 40) : y))
      )
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }
  function begin() {
    if (change) setDraft(value(active.row, active.column))
  }
  function key(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    const command = mac ? e.metaKey : e.ctrlKey
    const writing = draft !== undefined
    const go = (down: number, right: number) => {
      e.preventDefault()
      e.stopPropagation()
      const from = e.shiftKey && !['Enter', 'Tab'].includes(e.key) ? end : active
      const to = command
        ? edge(from, down, right)
        : { row: clamp(from.row + down, rows - 1), column: clamp(from.column + right, columns - 1) }
      if (from === end) choose(active, to)
      else choose(to)
    }
    if (writing) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        return setDraft(undefined)
      }
      if (e.key === 'Enter' && e.altKey) {
        e.preventDefault()
        const el = e.currentTarget as HTMLTextAreaElement
        el.setRangeText('\n', el.selectionStart, el.selectionEnd, 'end')
        return setDraft(el.value)
      }
      if (e.key === 'Enter' && !command) {
        settle()
        return go(e.shiftKey ? -1 : 1, 0)
      }
      if (e.key === 'Tab') {
        settle()
        return go(0, e.shiftKey ? -1 : 1)
      }
      if (command && e.key.toLowerCase() === 's') settle()
      return
    }
    const page = Math.max(1, Math.floor((view.height - head) / tall) - 1)
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      PageUp: [-page, 0],
      PageDown: [page, 0]
    }
    if (moves[e.key] && !e.altKey) return go(...moves[e.key])
    if (e.key === 'Tab' && !command) {
      // At the edges the focus goes on to what comes next.
      if (e.shiftKey ? active.column === 0 : active.column === columns - 1) return
      return go(0, e.shiftKey ? -1 : 1)
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      const column = e.key === 'Home' ? 0 : columns - 1
      const to = {
        row: command ? (e.key === 'Home' ? 0 : rows - 1) : (e.shiftKey ? end : active).row,
        column
      }
      return e.shiftKey ? choose(active, to) : choose(to)
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault()
      if (e.shiftKey && e.key === 'Enter') return go(-1, 0)
      return change ? begin() : go(1, 0)
    }
    if (e.key === 'Escape' && many) {
      e.stopPropagation()
      return choose(active)
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && change && !command) {
      e.preventDefault()
      return void wipe()
    }
    if (!command) return
    const letter = e.key.toLowerCase()
    if (letter === 'a') {
      e.preventDefault()
      setArea({ from: { row: 0, column: 0 }, to: { row: rows - 1, column: columns - 1 } })
    } else if (letter === 'f') {
      e.preventDefault()
      e.stopPropagation()
      search.current?.select()
    } else if (step && (letter === 'z' || letter === 'y')) {
      e.preventDefault()
      e.stopPropagation()
      step(letter === 'y' || e.shiftKey ? 'forth' : 'back')
    }
  }
  /** Changes made to whole rows or columns, from the last one to the first one. */
  const each = (from: number, to: number, act: (old: Table, at: number) => Table) => {
    let next = table
    for (let i = to; i >= from; i--) next = act(next, i)
    return next
  }
  const removeColumns = () => {
    const next = each(first, last, removeColumn)
    setSizes(widths.filter((_, i) => i < first || i > last).slice(0, Math.max(1, next.width)))
    change?.(next)
    choose({ row: active.row, column: Math.max(0, first - (first >= next.width ? 1 : 0)) })
  }
  const insertColumn = (at: number) => {
    if (columns >= tableLimits.columns) return toast(tr('tableFull'), { kind: 'error' })
    const next = table.rows.length ? addColumn(table, at) : table
    setSizes([...widths.slice(0, at), 96, ...widths.slice(at)])
    change?.(next)
    setArea({ from: { row: 0, column: at }, to: { row: rows - 1, column: at } })
    input.current?.focus()
  }
  const insertRow = (at: number) => {
    if (rows >= tableLimits.rows) return toast(tr('tableFull'), { kind: 'error' })
    change?.(addRow(table, at))
    setArea({ from: { row: at, column: 0 }, to: { row: at, column: columns - 1 } })
    input.current?.focus()
  }
  /** The end of the table is only there once it has been drawn. */
  const grown = useRef(rows)
  useEffect(() => {
    if (rows === grown.current + 1 && active.row === rows - 1) reveal({ row: rows - 1, column: first })
    grown.current = rows
  }, [rows])
  const label = columnName(first) + (top + 1) + (many ? ':' + columnName(last) + (bottom + 1) : '')
  const hand = () => annotate(`${name} · ${label}\n` + fenced(writeBlock(chosen())))
  const menu = (e: React.MouseEvent) => {
    settle()
    const hit = under(e.clientX, e.clientY)
    const inside =
      hit.row >= top && hit.row <= bottom && hit.column >= first && hit.column <= last && !hit.whole
    const whole = areaOf(hit, hit)
    if (!inside && !(hit.whole === 'row' && many && hit.row >= top && hit.row <= bottom)) {
      setArea(whole)
      // The choices below are about what was just chosen, which is only there after the next drawing.
      const { clientX: x, clientY: y } = e
      e.preventDefault()
      return void requestAnimationFrame(() => offer.current({ x, y }))
    }
    offer.current(e)
  }
  const offer = useRef<(at: React.MouseEvent | { x: number; y: number }) => void>(() => undefined)
  offer.current = (at) =>
    openMenu(at, [
      {
        label: tr('copy'),
        id: 'gridCopy',
        run: () => void window.shikaki.call('copy', { code: writeBlock(chosen()) }).catch(() => undefined)
      },
      { label: tr('note'), id: 'gridNote', run: hand },
      '-',
      ...(change
        ? ([
            { label: tr('rowAbove'), id: 'rowAbove', run: () => insertRow(top) },
            { label: tr('rowBelow'), id: 'rowBelow', run: () => insertRow(bottom + 1) },
            { label: tr('columnBefore'), id: 'columnBefore', run: () => insertColumn(first) },
            { label: tr('columnAfter'), id: 'columnAfter', run: () => insertColumn(last + 1) },
            '-',
            {
              label: tr('sortUp').replace('{name}', () => columnName(active.column)),
              id: 'sortUp',
              detail: tr('sortNote'),
              run: () => change(sortRows(table, active.column, false))
            },
            {
              label: tr('sortDown').replace('{name}', () => columnName(active.column)),
              id: 'sortDown',
              run: () => change(sortRows(table, active.column, true))
            },
            '-',
            { label: tr('wipeCells'), id: 'wipeCells', run: () => void wipe() },
            {
              label: tr('dropRows').replace('{n}', () => String(bottom - top + 1)),
              id: 'dropRows',
              danger: true,
              run: () => {
                change(each(top, bottom, removeRow))
                choose({ row: Math.max(0, Math.min(top, rows - (bottom - top) - 2)), column: active.column })
              }
            },
            {
              label: tr('dropColumns').replace('{n}', () => String(last - first + 1)),
              id: 'dropColumns',
              danger: true,
              run: removeColumns
            }
          ] as const)
        : [])
    ])
  const words = query.trim().toLowerCase()
  const hits = useMemo(() => {
    const out: Spot[] = []
    if (words)
      table.rows.forEach((x, row) =>
        x.cells.forEach((y, column) => {
          if (out.length < 5000 && y.value.toLowerCase().includes(words)) out.push({ row, column })
        })
      )
    return out
  }, [words, table])
  const at = hits.findIndex((x) => x.row === active.row && x.column === active.column)
  const next = (by: number) => {
    if (!hits.length) return
    const after = hits.findIndex(
      (x) => x.row > active.row || (x.row === active.row && x.column > active.column)
    )
    const to = at >= 0 ? at + by : by > 0 ? Math.max(0, after) : (after < 0 ? hits.length : after) - 1
    choose(hits[(to + hits.length) % hits.length])
  }
  const from = Math.max(1, Math.floor(view.top / tall) - 4)
  const until = Math.min(rows, from + Math.ceil(view.height / tall) + 10)
  let left = lefts.findIndex((x) => x > view.left + numbers) - 2
  if (left < 0) left = 0
  let right = lefts.findIndex((x) => x > view.left + view.width)
  if (right < 0) right = columns
  const shown = Array.from({ length: Math.min(columns, right + 1) - left }, (_, i) => left + i)
  const line = (row: number) => (
    <>
      <span className="gridNumber" role="rowheader" data-chosen={row >= top && row <= bottom}>
        {row + 1}
      </span>
      {shown.map((column) => {
        const text = value(row, column)
        const mark = row >= top && row <= bottom && column >= first && column <= last
        return (
          <span
            key={column}
            role="gridcell"
            className="gridCell"
            aria-colindex={column + 1}
            aria-selected={mark}
            data-cell={columnName(column) + (row + 1)}
            data-active={row === active.row && column === active.column}
            data-chosen={mark && many}
            data-hit={!!words && text.toLowerCase().includes(words)}
            style={{ left: lefts[column], width: widths[column] }}
          >
            {text.replace(/\r?\n/g, ' ⏎ ')}
          </span>
        )
      })}
    </>
  )
  const sum = many && (bottom - top + 1) * (last - first + 1) <= 200000 ? totals(chosen().flat()) : undefined
  // It follows its cell by hand, because the first row does not scroll and the others do.
  const x = lefts[active.column] - view.left
  const y = active.row === 0 ? lettersTall : head + (active.row - 1) * tall - view.top
  return (
    <div className="gridPane" data-writing={draft !== undefined}>
      <div className="gridStage">
        <div
          ref={box}
          className="gridBox"
          role="grid"
          aria-label={name}
          aria-rowcount={rows}
          aria-colcount={columns}
          aria-readonly={!change}
          aria-multiselectable
          onPointerDown={press}
          onDoubleClick={(e) => {
            const hit = under(e.clientX, e.clientY)
            if (!hit.whole && !(e.target as Element).closest('.gridGrip')) begin()
          }}
          onContextMenu={menu}
        >
          <div style={{ width: lefts[columns], height: head + (rows - 1) * tall }}>
            <div className="gridHead" style={{ width: lefts[columns] }}>
              <div className="gridLetters">
                <span className="gridNumber" style={{ width: numbers }} />
                {shown.map((column) => (
                  <span
                    key={column}
                    className="gridLetter"
                    role="columnheader"
                    data-chosen={column >= first && column <= last}
                    style={{ left: lefts[column], width: widths[column] }}
                  >
                    {columnName(column)}
                    <i
                      className="gridGrip"
                      onPointerDown={(e) => resize(e, column)}
                      onDoubleClick={() =>
                        setSizes(widths.map((x, i) => (i === column ? fitting(table, column, 640) : x)))
                      }
                    />
                  </span>
                ))}
              </div>
              <div className="gridRow" role="row" aria-rowindex={1} style={{ '--numbers': numbers + 'px' }}>
                {line(0)}
              </div>
            </div>
            {Array.from({ length: Math.max(0, until - from) }, (_, i) => from + i).map((row) => (
              <div
                key={row}
                className="gridRow"
                role="row"
                aria-rowindex={row + 1}
                style={{ top: head + (row - 1) * tall, width: lefts[columns], '--numbers': numbers + 'px' }}
              >
                {line(row)}
              </div>
            ))}
          </div>
        </div>
        <div
          ref={over}
          className="gridOver"
          style={{
            left: numbers,
            top: active.row === 0 ? lettersTall : head,
            width: Math.max(0, view.width - numbers),
            height: Math.max(0, view.height - (active.row === 0 ? lettersTall : head))
          }}
        >
          <textarea
            ref={input}
            className="gridInput"
            data-id="gridInput"
            rows={1}
            spellCheck={false}
            readOnly={!change}
            aria-label={label + (draft === undefined ? ' ' + value(active.row, active.column) : '')}
            value={draft ?? ''}
            style={{
              left: x - numbers,
              top: y - (active.row === 0 ? lettersTall : head),
              minWidth: widths[active.column] + 1,
              maxWidth: Math.max(widths[active.column] + 1, Math.min(460, view.width - x - 8))
            }}
            onChange={(e) => change && setDraft(e.target.value)}
            onBlur={settle}
            onKeyDown={key}
            onCopy={(e) => {
              if (draft !== undefined) return
              e.preventDefault()
              e.clipboardData.setData('text/plain', writeBlock(chosen()))
            }}
            onCut={(e) => {
              if (draft !== undefined || !change) return
              e.preventDefault()
              e.clipboardData.setData('text/plain', writeBlock(chosen()))
              wipe()
            }}
            onPaste={(e) => {
              if (draft !== undefined || !change) return
              e.preventDefault()
              const values = readBlock(e.clipboardData.getData('text/plain'))
              if (values.length === 1 && values[0].length === 1 && !values[0][0]) return
              // One value fills everything that is chosen.
              const block =
                many && values.length === 1 && values[0].length === 1
                  ? chosen().map((x) => x.map(() => values[0][0]))
                  : values
              const start = { row: top, column: first }
              if (put(start, block))
                setArea({
                  from: start,
                  to: {
                    row: top + block.length - 1,
                    column: first + Math.max(...block.map((x) => x.length)) - 1
                  }
                })
            }}
          />
        </div>
      </div>
      <div className="gridFoot">
        <b data-id="gridAt">{label}</b>
        <span className="clip grow" data-id="gridValue">
          {many
            ? sum?.count
              ? tr('gridTotal')
                  .replace('{sum}', () => sum.sum.toLocaleString(locale, { maximumFractionDigits: 10 }))
                  .replace('{n}', () => sum.count.toLocaleString(locale))
              : `${bottom - top + 1} × ${last - first + 1}`
            : value(active.row, active.column)}
        </span>
        <label className="gridFind" data-none={!!words && !hits.length}>
          <Search />
          <input
            ref={search}
            type="search"
            value={query}
            placeholder={tr('search')}
            aria-label={tr('search')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') {
                e.preventDefault()
                next(e.shiftKey ? -1 : 1)
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setQuery('')
                input.current?.focus()
              }
            }}
          />
          {!!words && <small>{`${at + 1 || (hits.length ? '–' : 0)}/${hits.length}`}</small>}
        </label>
        {change && (
          <>
            <button data-id="gridRow" title={tr('rowAtEnd')} onClick={() => insertRow(table.rows.length)}>
              <Plus />
              {tr('row')}
            </button>
            <button data-id="gridColumn" title={tr('columnAtEnd')} onClick={() => insertColumn(columns)}>
              <Plus />
              {tr('column')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
