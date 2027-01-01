import { useDeferredValue, useEffect, useRef, useState } from 'react'
import {
  Bookmark,
  ChevronRight,
  Eraser,
  FileDown,
  Folder,
  FolderInput,
  FolderPlus,
  History,
  Import,
  Pencil,
  Search,
  Trash2,
  X
} from 'lucide-react'
import { siteName } from '../../core/browser/address'
import { bare, plain } from '../../core/browser/suggest'
import type { Mark, Visit } from '../../shared/browser'
import { locale, tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'
import { openBring } from './bring'
import { allWithin, changeMark, childrenOf, decode, Lit, removeMark, SiteIcon, useMarks } from './kept'
import { foldersOf } from './star'

export type ShelfKind = 'past' | 'kept'
type Props = {
  kind: ShelfKind
  show: (kind: ShelfKind | undefined) => void
  open: (url: string) => void
  openBeside: (url: string) => void
}
const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
const date = new Intl.DateTimeFormat(locale, { dateStyle: 'full' })
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0)
function dayOf(at: number) {
  const days = Math.round((midnight(Date.now()) - midnight(at)) / 86400000)
  return days === 0 ? tr('aiToday') : days === 1 ? tr('yesterday') : date.format(at)
}
/** Opens where people expect it: here, or beside this page with the usual keys. */
const opener = (url: string, { open, openBeside }: Pick<Props, 'open' | 'openBeside'>) => ({
  onClick: (e: React.MouseEvent) => (e.metaKey || e.ctrlKey ? openBeside(url) : open(url)),
  onAuxClick: (e: React.MouseEvent) => {
    if (e.button === 1) openBeside(url)
  }
})

/** Where the person has been and what they keep, in the place of the page. */
export function Shelf(props: Props) {
  const { kind, show } = props
  const [query, setQuery] = useState('')
  const words = useDeferredValue(query.trim())
  return (
    <div
      className="webShelf"
      data-id="shelf"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.stopPropagation()
        if (query) setQuery('')
        else show(undefined)
      }}
    >
      <header>
        <div className="segments" role="group" aria-label={tr('browser')}>
          {(['past', 'kept'] as const).map((x) => (
            <button key={x} data-id={'shelf-' + x} aria-pressed={kind === x} onClick={() => show(x)}>
              {x === 'past' ? <History /> : <Bookmark />}
              {tr(x === 'past' ? 'browserPast' : 'bookmarks')}
            </button>
          ))}
        </div>
        <label className="shelfSearch">
          <Search />
          <input
            autoFocus
            key={kind}
            type="search"
            maxLength={200}
            value={query}
            placeholder={tr(kind === 'past' ? 'searchPast' : 'searchMarks')}
            aria-label={tr(kind === 'past' ? 'searchPast' : 'searchMarks')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {kind === 'past' ? <PastTools /> : <KeptTools />}
        <button
          className="iconButton"
          title={tr('close')}
          data-id="closeShelf"
          onClick={() => show(undefined)}
        >
          <X />
        </button>
      </header>
      {kind === 'past' ? <Past {...{ ...props, words }} /> : <Kept {...{ ...props, words }} />}
    </div>
  )
}
const cleared = 'pastCleared'
function PastTools() {
  async function clear(since: number, name: string) {
    const question = tr('clearPastAsk').replace('{when}', () => tr(name))
    if (!(await verify(question, true, tr('clearNow'), tr('cancelChoice'), true))) return
    await window.shikaki
      .call('forgetHistory', { since })
      .then(() => {
        window.dispatchEvent(new Event(cleared))
        toast(tr('cleared'), { kind: 'done' })
      })
      .catch(() => toast(tr('failed'), { kind: 'error' }))
  }
  return (
    <button
      className="iconButton"
      data-id="clearPast"
      title={tr('clearPast')}
      onClick={(e) =>
        openMenu(e, [
          { label: tr('lastHour'), run: () => void clear(Date.now() - 3600000, 'lastHour') },
          { label: tr('aiToday'), run: () => void clear(midnight(Date.now()), 'aiToday') },
          { label: tr('allTime'), id: 'clearAllPast', danger: true, run: () => void clear(0, 'allTime') }
        ])
      }
    >
      <Eraser />
    </button>
  )
}
function Past({ words, ...props }: Props & { words: string }) {
  const [list, setList] = useState<Visit[]>()
  const [more, setMore] = useState(false)
  const [again, setAgain] = useState(0)
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)
  const page = 100
  useEffect(() => {
    const load = () => setAgain((n) => n + 1)
    window.addEventListener(cleared, load)
    return () => window.removeEventListener(cleared, load)
  }, [])
  useEffect(() => {
    let current = true
    window.shikaki
      .call('pastPages', { query: words })
      .then((found) => {
        if (!current) return
        setFailed(false)
        setList(found)
        setMore(found.length === page)
      })
      .catch(() => current && setFailed(true))
    return () => {
      current = false
    }
  }, [words, again])
  async function next() {
    if (busy.current || !more || !list?.length) return
    busy.current = true
    const found = await window.shikaki
      .call('pastPages', { query: words, before: { at: list.at(-1)!.at, id: list.at(-1)!.id } })
      .catch(() => [])
    busy.current = false
    setList((old) => (old === list ? [...old, ...found] : old))
    setMore(found.length === page)
  }
  if (failed)
    return (
      <div className="paneEmpty">
        <History />
        <b>{tr('failed')}</b>
        <button onClick={() => setAgain((n) => n + 1)}>{tr('tryAgain')}</button>
      </div>
    )
  if (!list) return <div className="shelfList" aria-busy="true" />
  if (!list.length)
    return (
      <div className="paneEmpty">
        <History />
        <b>{tr(words ? 'nothingFits' : 'noPast')}</b>
        {!words && <p>{tr('noPastHelp')}</p>}
      </div>
    )
  const days: { day: string; visits: Visit[] }[] = []
  for (const visit of list) {
    const day = dayOf(visit.at)
    if (days.at(-1)?.day !== day) days.push({ day, visits: [] })
    days.at(-1)!.visits.push(visit)
  }
  return (
    <div
      className="shelfList"
      onScroll={(e) => {
        const box = e.currentTarget
        if (box.scrollTop + box.clientHeight > box.scrollHeight - 400) void next()
      }}
    >
      {days.map(({ day, visits }) => (
        <section key={day}>
          <h3>{day}</h3>
          <ul>
            {visits.map((x) => (
              <li key={x.id}>
                <button className="shelfRow" title={x.url} {...opener(x.url, props)}>
                  <time className="tabular">{clock.format(x.at)}</time>
                  <SiteIcon url={x.url} />
                  <span className="clip">
                    <b>
                      <Lit text={x.title || siteName(x.url)} words={words} />
                    </b>
                    <span>
                      <Lit text={decode(bare(x.url))} words={words} />
                    </span>
                  </span>
                </button>
                <button
                  className="iconButton"
                  title={tr('forgetPlace')}
                  onClick={() =>
                    void window.shikaki
                      .call('forgetHistory', { url: x.url })
                      .then(() => setList((old) => old?.filter((y) => y.url !== x.url)))
                      .catch(() => toast(tr('failed'), { kind: 'error' }))
                  }
                >
                  <X />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {more && (
        <button className="quietButton" onClick={() => void next()}>
          {tr('showMore')}
        </button>
      )}
    </div>
  )
}

const making = 'newMarkFolder'
function KeptTools() {
  return (
    <>
      <button
        className="iconButton"
        data-id="newMarkFolder"
        title={tr('newFolder')}
        onClick={() => window.dispatchEvent(new Event(making))}
      >
        <FolderPlus />
      </button>
      <button
        className="iconButton"
        data-id="marksMore"
        title={tr('bringOrSave')}
        onClick={(e) =>
          openMenu(e, [
            {
              label: tr('bringIn'),
              id: 'bringIn',
              icon: <Import />,
              run: openBring
            },
            {
              label: tr('saveMarks'),
              id: 'saveMarks',
              icon: <FileDown />,
              run: () =>
                void window.shikaki
                  .call('saveMarks')
                  .then((saved) => saved && toast(tr('saved'), { kind: 'done' }))
                  .catch(() => toast(tr('failed'), { kind: 'error' }))
            }
          ])
        }
      >
        <FolderInput />
      </button>
    </>
  )
}
type Line = Mark & { depth: number }
function Kept({ words, ...props }: Props & { words: string }) {
  const marks = useMarks()
  const [unfolded, setUnfolded] = useState<number[]>([])
  const [edited, edit] = useState<number>()
  const [dragged, drag] = useState(0)
  /** Where it would go: into a folder, or before a line of the same folder. */
  const [target, aim] = useState<{ parent: number; before?: number; into?: boolean }>()
  useEffect(() => {
    const make = () => void changeMark({ do: 'add', title: tr('newFolder') }).then((id) => id && edit(id))
    window.addEventListener(making, make)
    return () => window.removeEventListener(making, make)
  }, [])
  const wanted = plain(words).split(/\s+/).filter(Boolean)
  const linesOf = (parent: number, depth: number): Line[] =>
    childrenOf(marks, parent).flatMap((x) => [
      { ...x, depth },
      ...(!x.url && unfolded.includes(x.id) ? linesOf(x.id, depth + 1) : [])
    ])
  const lines = wanted.length
    ? marks
        .filter((x) => x.url && wanted.every((w) => plain(x.title + '\n' + decode(x.url!)).includes(w)))
        .map((x) => ({ ...x, depth: 0 }))
    : linesOf(0, 0)
  const inside = (id: number): number[] => [
    id,
    ...childrenOf(marks, id).flatMap((x) => (x.url ? [] : inside(x.id)))
  ]
  function shift(line: Line, by: 1 | -1) {
    const beside = childrenOf(marks, line.parent)
    const at = beside.findIndex((x) => x.id === line.id)
    if (!beside[at + by]) return
    const before = by < 0 ? beside[at - 1].id : beside[at + 2]?.id
    void changeMark({ do: 'move', id: line.id, parent: line.parent, before })
  }
  if (!marks.length)
    return (
      <div className="paneEmpty">
        <Bookmark />
        <b>{tr('noMarks')}</b>
        <p>{tr('noMarksHelp')}</p>
        <button data-id="bringFirst" onClick={openBring}>
          <Import />
          {tr('bringIn')}
        </button>
      </div>
    )
  if (!lines.length)
    return (
      <div className="paneEmpty">
        <Bookmark />
        <b>{tr('nothingFits')}</b>
      </div>
    )
  return (
    <div className="shelfList" data-dragging={dragged > 0}>
      <ul>
        {lines.map((x) => {
          if (edited === x.id) return <Edit key={x.id} mark={x} close={() => edit(undefined)} />
          const open = unfolded.includes(x.id)
          const count = x.url ? 0 : allWithin(marks, x.id).length
          return (
            <li
              key={x.id}
              data-mark={x.id}
              data-dragged={dragged === x.id}
              data-before={target?.before === x.id}
              data-into={!!target?.into && target.parent === x.id}
              style={{ '--depth': x.depth } as React.CSSProperties}
              draggable={!words}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', x.url ?? x.title)
                drag(x.id)
              }}
              onDragEnd={() => {
                drag(0)
                aim(undefined)
              }}
              onDragOver={(e) => {
                if (!dragged || inside(dragged).includes(x.id)) return
                e.preventDefault()
                const box = e.currentTarget.getBoundingClientRect()
                const part = (e.clientY - box.top) / box.height
                const beside = childrenOf(marks, x.parent)
                const next = beside[beside.findIndex((y) => y.id === x.id) + 1]?.id
                if (!x.url && part > 0.25 && part < 0.75) aim({ parent: x.id, into: true })
                else aim({ parent: x.parent, before: part < 0.5 ? x.id : next })
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (dragged && target)
                  void changeMark({ do: 'move', id: dragged, parent: target.parent, before: target.before })
                drag(0)
                aim(undefined)
              }}
            >
              <button
                className="shelfRow"
                title={x.url}
                aria-expanded={x.url ? undefined : open}
                onKeyDown={(e) => {
                  if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key) || words) return
                  e.preventDefault()
                  shift(x, e.key === 'ArrowUp' ? -1 : 1)
                }}
                {...(x.url
                  ? opener(x.url, props)
                  : {
                      onClick: () =>
                        setUnfolded((old) => (open ? old.filter((y) => y !== x.id) : [...old, x.id]))
                    })}
              >
                {x.url ? <SiteIcon url={x.url} /> : <ChevronRight className="chevron" data-open={open} />}
                {!x.url && <Folder />}
                <span className="clip">
                  <b>
                    <Lit text={x.title || siteName(x.url ?? '')} words={words} />
                  </b>
                  {x.url && (
                    <span>
                      <Lit text={decode(bare(x.url))} words={words} />
                    </span>
                  )}
                </span>
                {!x.url && <small className="tabular">{count}</small>}
              </button>
              <button className="iconButton" title={tr('edit')} data-id="editMark" onClick={() => edit(x.id)}>
                <Pencil />
              </button>
              <button className="iconButton" title={tr('dropMark')} onClick={() => void removeMark(x)}>
                <Trash2 />
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
function Edit({ mark, close }: { mark: Line; close: () => void }) {
  const marks = useMarks()
  const [title, setTitle] = useState(mark.title)
  const [url, setUrl] = useState(mark.url ?? '')
  const [parent, setParent] = useState(mark.parent)
  const own = new Set([mark.id, ...foldersOf(marks, mark.id).map((x) => x.id)])
  const right = !mark.url || !!siteName(url.trim())
  async function save() {
    if (!title.trim() || !right) return
    const next = { title: title.trim(), ...(mark.url && { url: url.trim() }) }
    if ((await changeMark({ do: 'edit', id: mark.id, ...next })) === undefined) return
    if (parent !== mark.parent) await changeMark({ do: 'move', id: mark.id, parent })
    close()
  }
  return (
    <li className="markEdit">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
          e.stopPropagation()
          close()
        }}
      >
        <input
          autoFocus
          value={title}
          maxLength={500}
          aria-label={tr('markName')}
          placeholder={tr('markName')}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTitle(e.target.value)}
        />
        {mark.url && (
          <input
            value={url}
            maxLength={8192}
            aria-label={tr('url')}
            aria-invalid={!right}
            spellCheck={false}
            onChange={(e) => setUrl(e.target.value)}
          />
        )}
        <select value={parent} aria-label={tr('folder')} onChange={(e) => setParent(Number(e.target.value))}>
          <option value={0}>{tr('bookmarks')}</option>
          {foldersOf(marks)
            .filter((x) => !own.has(x.id))
            .map((x) => (
              <option key={x.id} value={x.id}>
                {'\u2003'.repeat(x.depth + 1) + x.title}
              </option>
            ))}
        </select>
        <button type="button" onClick={close}>
          {tr('cancelChoice')}
        </button>
        <button className="primary" disabled={!title.trim() || !right}>
          {tr('save')}
        </button>
      </form>
    </li>
  )
}
