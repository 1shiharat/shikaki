import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, File, FileImage, FileText, Search, SquareTerminal } from 'lucide-react'
import type { FileChange } from '../../core/skills/merge'
import { plainEnds } from '../../core/skills/lines'
import { limits } from '../../core/skills/paths'
import { isProgram } from '../../core/skills/runs'
import { finds, folded } from '../../core/skills/search'
import { folderOf, rowsOf, type Draft, type Row } from '../../core/skills/tree'
import { tr } from '../i18n'
import { Counted } from '../git/counted'
import type { MenuItem } from '../shell/menu'
import { openMenu } from '../shell/menu'
import { textOf } from './draft'

/** The kind under which a file of the tree is dragged to another folder of it. */
const own = 'application/x-shikaki-skill-file'
const many = 60
/** A search may find several places in one file, and each of them is a line of its own. */
const keyOf = ({ path, line }: { path: string; line?: number }) => (line ? path + ':' + line : path)
type Hit = { path: string; line: number; text: string }
export type Naming = { path: string; kind: 'new' | 'rename' }

/** The files of a skill. Everything the mouse can do here has a key as well. */
export function SkillTree({
  files,
  changes,
  selected,
  open,
  locked,
  naming,
  name,
  settle,
  menu,
  remove,
  move,
  drop
}: {
  files: Draft[]
  changes: FileChange[]
  selected: string
  open: (path: string, line?: number) => void
  locked: boolean
  naming?: Naming
  /** Begins to write a name, for something new or for what is there. */
  name: (naming?: Naming) => void
  /** Takes the name that was written. */
  settle: (naming: Naming, to: string) => boolean
  menu: (row: Row) => (MenuItem | false | undefined)[]
  remove: (path: string) => void
  move: (from: string, folder: string) => void
  /** Files that came from the disk, and the folder they were dropped on. */
  drop: (paths: string[], folder: string) => void
}) {
  const [closed, close] = useState<ReadonlySet<string>>(() =>
    files.length > many
      ? new Set(
          files.map((x) => x.path.split('/')[0]).filter((x) => files.some((y) => y.path.startsWith(x + '/')))
        )
      : new Set()
  )
  const [query, search] = useState('')
  const [at, setAt] = useState(selected)
  const [over, setOver] = useState<string>()
  const box = useRef<HTMLDivElement>(null)
  const words = query.trim()
  const hits = useHits(files, words)
  const rows = useMemo<(Row & { line?: number; detail?: string })[]>(() => {
    if (!words)
      return rowsOf(
        files.map((x) => x.path),
        closed
      )
    const named = files
      .filter((x) => finds(words, x.path))
      .map((x) => ({ ...flat(x.path), detail: folderOf(x.path) }))
    return [...named, ...hits.map((x) => ({ ...flat(x.path), line: x.line, detail: `${x.line}  ${x.text}` }))]
  }, [files, closed, words, hits])
  // The chosen file is always in sight, also when it was made a moment ago.
  useEffect(() => {
    setAt((old) => (old.startsWith(selected + ':') ? old : selected))
    close((old) => {
      const parents = [...old].filter((x) => selected.startsWith(x + '/'))
      return parents.length ? new Set([...old].filter((x) => !parents.includes(x))) : old
    })
  }, [selected])
  const marks = useMemo(() => new Map(changes.map((x) => [x.path, x])), [changes])
  const gone = words ? [] : changes.filter((x) => x.kind === 'removed')
  const here = rows.findIndex((x) => keyOf(x) === at)
  const focus = (i: number) => {
    const row = rows[Math.max(0, Math.min(rows.length - 1, i))]
    if (!row) return
    setAt(keyOf(row))
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus())
  }
  const toggle = (path: string, shut = !closed.has(path)) =>
    close((old) => {
      const next = new Set(old)
      if (shut) next.add(path)
      else next.delete(path)
      return next
    })
  function keys(e: React.KeyboardEvent, row: Row, i: number) {
    const act = (work: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      work()
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'ArrowDown') return act(() => focus(i + 1))
    if (e.key === 'ArrowUp') return act(() => focus(i - 1))
    if (e.key === 'Home') return act(() => focus(0))
    if (e.key === 'End') return act(() => focus(rows.length - 1))
    if (e.key === 'ArrowRight' && row.dir)
      return act(() => (closed.has(row.path) ? toggle(row.path, false) : focus(i + 1)))
    if (e.key === 'ArrowLeft')
      return act(() =>
        row.dir && !closed.has(row.path)
          ? toggle(row.path, true)
          : focus(rows.findIndex((x) => x.path === folderOf(row.path)))
      )
    if (locked) return
    if (e.key === 'F2') return act(() => name({ path: row.path, kind: 'rename' }))
    if (e.key === 'Delete' || e.key === 'Backspace') return act(() => remove(row.path))
  }
  const target = (row?: Row) => (!row ? '' : row.dir ? row.path : folderOf(row.path))
  const takes = ({ dataTransfer: { types } }: React.DragEvent) =>
    !locked && (types.includes('Files') || types.includes(own))
  const dragging = (e: React.DragEvent, row?: Row) => {
    if (!takes(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(own) ? 'move' : 'copy'
    setOver(target(row))
  }
  const dropped = (e: React.DragEvent, row?: Row) => {
    if (!takes(e)) return
    e.preventDefault()
    e.stopPropagation()
    setOver(undefined)
    const from = e.dataTransfer.getData(own)
    if (from) return move(from, target(row))
    const paths = [...e.dataTransfer.files].map((x) => window.shikaki.placeOf(x)).filter(Boolean)
    if (paths.length) drop(paths, target(row))
  }
  const field = (value: string, depth: number) => (
    <NameField
      key="naming"
      value={value}
      depth={depth}
      hint={tr('skillNewFileHint')}
      done={(to) => !naming || settle(naming, to)}
      leave={() => {
        name(undefined)
        requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus())
      }}
    />
  )
  return (
    <div
      className="skillTree"
      data-over={over === ''}
      onDragOver={(e) => dragging(e)}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(undefined)
      }}
      onDrop={(e) => dropped(e)}
    >
      <label className="findBox">
        <Search />
        <input
          type="search"
          data-id="skillFileSearch"
          value={query}
          placeholder={tr('searchFiles')}
          aria-label={tr('searchFiles')}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape' && query) {
              e.stopPropagation()
              e.preventDefault()
              search('')
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              focus(0)
            }
            if (e.key === 'Enter' && rows[0]) open(rows[0].path, rows[0].line)
          }}
        />
      </label>
      <div className="skillRowsBox" role="tree" aria-label={tr('files')} ref={box}>
        {naming?.kind === 'new' && !naming.path && field('', 0)}
        {rows.map((row, i) => {
          const mark = marks.get(row.path)
          const file = files.find((x) => x.path === row.path)
          const shut = closed.has(row.path)
          const touched = row.dir && shut && changes.some((x) => x.path.startsWith(row.path + '/'))
          if (naming?.kind === 'rename' && naming.path === row.path && !words)
            return field(row.name, row.depth)
          const Icon = row.dir
            ? shut
              ? ChevronRight
              : ChevronDown
            : file && isProgram(file)
              ? SquareTerminal
              : /\.(?:png|jpe?g|gif|webp|avif|svg)$/i.test(row.path)
                ? FileImage
                : /\.(?:md|markdown|txt)$/i.test(row.path)
                  ? FileText
                  : File
          return [
            <button
              key={row.path + ':' + (row.line ?? '')}
              role="treeitem"
              className={'skillRow' + (!row.dir && row.path === selected ? ' on' : '')}
              style={{ paddingLeft: row.depth * 14 + 8 }}
              title={row.path}
              data-path={row.path}
              data-mark={mark?.kind ?? (touched ? 'inside' : undefined)}
              data-over={row.dir && over === row.path}
              aria-level={row.depth + 1}
              aria-selected={!row.dir && row.path === selected}
              aria-expanded={row.dir ? !shut : undefined}
              tabIndex={(here < 0 ? i === 0 : i === here) ? 0 : -1}
              draggable={!locked && !words}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData(own, row.path)
              }}
              onDragOver={(e) => dragging(e, row)}
              onDrop={(e) => dropped(e, row)}
              onFocus={() => setAt(keyOf(row))}
              onKeyDown={(e) => keys(e, row, i)}
              onDoubleClick={() => !locked && !row.dir && !words && name({ path: row.path, kind: 'rename' })}
              onClick={() => (row.dir ? toggle(row.path) : open(row.path, row.line))}
              onContextMenu={(e) => openMenu(e, menu(row))}
            >
              <Icon />
              <span className="clip">{row.name}</span>
              {row.detail && <small className="clip">{row.detail}</small>}
              {(mark || touched) && (
                <i className="changeMark" title={mark ? tr(markWords[mark.kind]) : tr('skillChanged')}>
                  {mark ? signs[mark.kind] : '•'}
                </i>
              )}
            </button>,
            naming?.kind === 'new' && naming.path === row.path && !words && field('', row.depth + 1)
          ]
        })}
        {gone.map((x) => (
          <div key={'-' + x.path} className="skillRow" data-mark="removed" title={x.path}>
            <File />
            <s className="clip">{x.path}</s>
            <i className="changeMark" title={tr(markWords.removed)}>
              {signs.removed}
            </i>
          </div>
        ))}
        {words && !rows.length && <p className="blank">{tr('empty')}</p>}
      </div>
      {words && hits.length >= mostHits && (
        <small className="blank">
          <Counted name="skillHitsMost" n={mostHits} />
        </small>
      )}
    </div>
  )
}
const flat = (path: string) => ({ path, name: path.split('/').at(-1)!, dir: false, depth: 0 })
export const signs = { added: '+', removed: '−', changed: '•', program: '⌘' } as const
export const markWords = {
  added: 'skillAdded',
  removed: 'skillRemoved',
  changed: 'skillChanged',
  program: 'skillProgramChanged'
} as const
const mostHits = 100
/** Where the words stand inside of the files. Long files and pictures are left out. */
function useHits(files: Draft[], words: string) {
  const [hits, setHits] = useState<Hit[]>([])
  useEffect(() => {
    let live = true
    if (words.length < 2) return setHits([])
    const timer = setTimeout(async () => {
      const out: Hit[] = []
      const word = folded(words)
      for (const x of files.filter((y) => 'text' in y || y.size <= limits.text)) {
        const text = await textOf(x)
        if (!live) return
        for (const [i, line] of plainEnds(text ?? '')
          .split('\n')
          .entries())
          if (out.length < mostHits && folded(line).includes(word))
            out.push({ path: x.path, line: i + 1, text: line.trim().slice(0, 120) })
      }
      if (live) setHits(out)
    }, 200)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [files, words])
  return hits
}
function NameField({
  value,
  depth,
  hint,
  done,
  leave
}: {
  value: string
  depth: number
  hint: string
  done: (to: string) => boolean
  leave: () => void
}) {
  const [text, setText] = useState(value)
  const over = useRef(false)
  const finish = (keep: boolean, last = !keep) => {
    if (over.current) return
    const to = text.trim()
    // A name that cannot be used may be mended, unless the person went on to something else.
    if (keep && to && to !== value && !done(to) && !last) return
    over.current = true
    leave()
  }
  return (
    <input
      className="skillName"
      style={{ marginLeft: depth * 14 + 8 }}
      autoFocus
      data-autosave
      data-id="skillFileName"
      aria-label={tr('fileName')}
      placeholder={hint}
      value={text}
      onFocus={(e) => {
        // The ending usually stays.
        const end = value.lastIndexOf('.')
        e.currentTarget.setSelectionRange(0, end > 0 ? end : value.length)
      }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') {
          e.preventDefault()
          finish(true)
        }
        if (e.key === 'Escape') {
          e.preventDefault()
          finish(false)
        }
      }}
      onBlur={() => finish(true, true)}
    />
  )
}
