import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Boxes,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns2,
  Copy,
  CopyPlus,
  Ellipsis,
  Folder,
  FolderGit2,
  FolderPlus,
  FolderX,
  GitBranch,
  GitBranchPlus,
  History,
  Link2,
  ListChecks,
  Lock,
  MailOpen,
  NotebookPen,
  GitPullRequest,
  Pencil,
  Play,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  SquarePen,
  SquareTerminal,
  StickyNote,
  Trash2,
  X
} from 'lucide-react'
import { plainLine } from '../../core/text/markdown'
import type { Bot, Room } from '../../shared/bots'
import type { Run, Snapshot, ThreadSummary } from '../../shared/model'
import type { Checkout, Checkouts } from '../../shared/worktree'
import { locale, tr, providerName } from '../i18n'
import { BotList, type BotTab } from '../bots/list'
import { useRowHeight } from '../settings/preferences'
import { chatDrag } from '../shell/drag'
import { openMenu, type MenuItem } from '../shell/menu'
import { preferencesStore as storage } from '../shell/preferences'
import { ProviderMark } from '../shell/providerMark'
import { toast } from '../shell/toast'
import { useNow } from '../shell/useNow'
import { TalkCard, usePeek } from './card'
import { useFolderDrop } from './folderDrop'
import { Gather, type GatherWay } from './gather'
import { PickBar, tidy } from './many'
import { MarkTree, TreeMarkIcon, markWords } from './mark'
import { folderOrders, keepOrder, moved, readOrder, talkOrders, type Order } from './order'
import { activityRows, everyTalk, folderName, recentRows, treeRows, type Row, type State } from './rows'
import { StateMark, ago, clock } from './state'
import { reviewsOf, useReviews } from '../git/hubStore'
import { RemoveTree } from './worktree'

const heights = { section: 28, repo: 33, checkout: 31, thread: 46, unopened: 30 }
/** In a chat only the title counts. The rest is shown on the card beside it. */
const plain = { ...heights, thread: 33 }
const slim = { ...heights, thread: 31 }
/** A folder on its way to another place in the list. */
const repoDrag = 'application/x-shikaki-repo'
type Props = {
  snapshot: Snapshot
  run: Run
  development: boolean
  checkouts: Checkouts
  refresh: () => void
  newTree: (project: number) => void
  /** Opens the conversations of other programs. */
  bring: () => void
  beside: (sid: number) => void
  openTerminal: (sid: number) => void
  editCommands: (project: number) => void
  /** Opens the pull requests and issues of a repository. */
  openHub: (project: number) => void
  /** Opens the page of a folder. */
  openPlace: (project: number) => void
  /** The folder whose page is open. */
  place: number
  opened: () => void
  openBot: (bot: Bot, tab: BotTab) => void
  newBot: () => void
  openRoom: (sid: number) => void
  putRoom: (room?: Room) => void
  showToday: () => void
  /** Whether the page about all bots is open. */
  today: boolean
}
const readFolded = () => {
  try {
    const value: unknown = JSON.parse(storage.getItem('folded') || '[]')
    return new Set(Array.isArray(value) ? value.filter((x) => typeof x === 'string') : [])
  } catch {
    return new Set<string>()
  }
}
export function Sidebar(props: Props) {
  const { snapshot, run, development, checkouts, refresh } = props
  const { threads, projects, running } = snapshot
  const sid = snapshot.t?.id ?? 0
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [archived, setArchived] = useState(false)
  const [folded, setFolded] = useState<ReadonlySet<string>>(readFolded)
  const [view, setView] = useState(storage.getItem('develop') === 'activity' ? 'activity' : 'tree')
  const [renaming, setRenaming] = useState('')
  const [aliases, bump] = useState(0)
  const [removing, setRemoving] = useState(0)
  const [syncing, setSyncing] = useState(0)
  const [order, setOrder] = useState(readOrder)
  const [gathering, setGathering] = useState<GatherWay>()
  const [marking, setMarking] = useState<Extract<Row, { type: 'checkout' }>>()
  /** The conversations that are picked, while some are. */
  const [picked, setPicked] = useState<ReadonlySet<number>>()
  const anchor = useRef(0)
  const [carried, setCarried] = useState('')
  /** Before which repository the carried one would go. Null is the end. */
  const [gap, setGap] = useState<string | null>()
  // Bots show their own state in their own list.
  const active = threads.filter((x) => running.includes(x.id) || snapshot.waiting.includes(x.id)).length
  const now = useNow(running.length ? 1000 : 30000)
  // Grouping by day only changes with the minute, not with every tick of a running clock.
  const minute = Math.floor(now / 60000)
  const rows = useMemo(() => {
    const source = {
      threads,
      projects,
      running,
      waiting: snapshot.waiting,
      checkouts,
      alias: (id: number) => storage.getItem(`alias:${id}`)
    }
    const options = { query, folded, archived, order }
    if (!development) return recentRows(source, options, minute * 60000)
    return view === 'activity' ? activityRows(source, options, minute * 60000) : treeRows(source, options)
  }, [
    threads,
    projects,
    running,
    snapshot.waiting,
    checkouts,
    query,
    folded,
    archived,
    development,
    view,
    minute,
    aliases,
    order
  ])
  const done = useFinished(running)
  const gits = rows.flatMap((x) => (x.type === 'repo' && x.git ? x.project : [])).join()
  useReviews(gits, development)
  const usual = !development ? plain : order.line || order.mark ? heights : slim
  const rowHeight = useRowHeight()
  const tall = useMemo(
    () => ({
      section: rowHeight(usual.section),
      repo: rowHeight(usual.repo),
      checkout: rowHeight(usual.checkout),
      thread: rowHeight(usual.thread, usual === heights ? 2 : 1),
      unopened: rowHeight(usual.unopened)
    }),
    [usual, rowHeight]
  )
  const { shown, peek, hide } = usePeek()
  const windowed = useVirtualizer({
    count: rows.length,
    getScrollElement: () => list.current,
    estimateSize: (i) => tall[rows[i].type],
    getItemKey: (i) => rows[i].key,
    overscan: 8
  })
  useEffect(() => windowed.measure(), [rows, tall])
  const wanted = useRef(0)
  useEffect(() => {
    const at = rows.findIndex((x) => x.type === 'thread' && x.thread.id === sid)
    if (at >= 0 && wanted.current !== sid) {
      wanted.current = sid
      windowed.scrollToIndex(at, { align: 'auto' })
    }
  }, [sid, rows])
  function fold(key: string) {
    const next = new Set(folded)
    if (!next.delete(key)) next.add(key)
    storeFolded(next)
  }
  function storeFolded(next: Set<string>) {
    setFolded(next)
    storage.setItem('folded', JSON.stringify([...next].slice(-500)))
  }
  const groups = rows.flatMap((x) =>
    x.type === 'section' || x.type === 'repo' || (x.type === 'checkout' && x.top) ? [x.key] : []
  )
  const allFolded = groups.length > 0 && groups.every((x) => folded.has(x))
  const changeOrder = (change: Partial<Order>) => {
    const next = { ...order, ...change }
    setOrder(next)
    keepOrder(next)
  }
  /** The repositories as they stand, so that moving one keeps the others where they are. */
  const repos = rows.flatMap((x) =>
    x.type === 'repo' ? [x.repo] : x.type === 'checkout' && x.top ? [x.checkout.repo] : []
  )
  const movable = development && view === 'tree' && !query && !archived
  const repoOf = (row: Row) =>
    !movable
      ? undefined
      : row.type === 'repo'
        ? row.repo
        : row.type === 'checkout' && row.top
          ? row.checkout.repo
          : undefined
  function put(repo: string, before: string | null) {
    const next = moved(repos, repo, before)
    // Folders that are not on screen now keep their place behind the others.
    changeOrder({
      folders: 'hand',
      hand: [...next, ...order.hand.filter((x) => !next.includes(x))].slice(0, 1000)
    })
  }
  /** Over which repository the pointer is, and on which side of its middle. */
  function gapAt(index: number) {
    let at = index
    while (at >= 0 && !repoOf(rows[at])) at--
    const repo = at < 0 ? undefined : repoOf(rows[at])
    if (!repo) return repos[0] ?? null
    return at === index ? repo : (repos[repos.indexOf(repo) + 1] ?? null)
  }
  const visible = rows.flatMap((x) => (x.type === 'thread' ? [x.thread] : []))
  const chosen = picked ? threads.filter((x) => picked.has(x.id)) : []
  const everyone = () => everyTalk(snapshot).map((x) => x.id)
  function pick(id: number, range = false) {
    const next = new Set(picked)
    const ids = visible.map((x) => x.id)
    const from = ids.indexOf(anchor.current),
      to = ids.indexOf(id)
    if (range && from >= 0 && to >= 0)
      for (const x of ids.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(x)
    else if (!next.delete(id)) next.add(id)
    if (!range) anchor.current = id
    setPicked(next)
  }
  async function doMany(act: Parameters<typeof tidy>[2]) {
    if (await tidy(run, chosen, act, everyone())) setPicked(undefined)
  }
  // Another list, or a search, shows other conversations than those that were picked.
  useEffect(() => setPicked(undefined), [archived, development, view])
  useEffect(() => {
    if (!picked) return
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        document.querySelector('dialog[open], .menu:popover-open')
      )
        return
      e.preventDefault()
      e.stopPropagation()
      setPicked(undefined)
    }
    addEventListener('keydown', escape, true)
    return () => removeEventListener('keydown', escape, true)
  }, [!picked])
  const falling = useFolderDrop(list, run, props.opened)
  const select = (id: number) => {
    void run('select', { sid: id })
    props.opened()
  }
  const create = (project: number) => {
    void run('create', { project })
    props.opened()
  }
  async function organize(
    thread: ThreadSummary,
    change: { pinned?: boolean; archived?: boolean; title?: string }
  ) {
    if (change.archived) return void (await tidy(run, [thread], 'archive', []))
    await run('organize', { sid: thread.id, ...change })
  }
  async function sync(checkout: Checkout, target: number, action: 'fetch' | 'pull' | 'push') {
    setSyncing(checkout.project)
    try {
      if ((await run('sync', { sid: target, action })) !== undefined)
        toast(tr(action) + ' · ' + checkout.branch, { kind: 'done' })
    } finally {
      setSyncing(0)
      refresh()
    }
  }
  const copy = async (code: string) => {
    await run('copy', { code })
    toast(tr('copied'), { kind: 'done' })
  }
  const threadMenu = (e: React.MouseEvent | React.KeyboardEvent, t: ThreadSummary) =>
    openMenu(e, [
      t.id !== sid && {
        label: tr('openBeside'),
        id: 'split',
        icon: <Columns2 />,
        run: () => props.beside(t.id)
      },
      { label: tr('new'), icon: <SquarePen />, run: () => create(t.project) },
      '-',
      {
        label: tr('rename'),
        id: 'rename',
        icon: <Pencil />,
        hint: 'F2',
        run: () => setRenaming('thread:' + t.id)
      },
      {
        label: tr(t.pinned ? 'unpin' : 'pinned'),
        id: 'pinned',
        icon: t.pinned ? <PinOff /> : <Pin />,
        run: () => void organize(t, { pinned: !t.pinned })
      },
      {
        label: tr('copySession'),
        icon: <Copy />,
        run: () => void copy(String(t.id))
      },
      {
        label: tr('duplicate'),
        id: 'duplicate',
        icon: <CopyPlus />,
        run: () => void run('fork', { sid: t.id, until: Number.MAX_SAFE_INTEGER }).then(props.opened)
      },
      !t.unread && {
        label: tr('markUnread'),
        id: 'unread',
        icon: <MailOpen />,
        run: () => void tidy(run, [t], 'unread', [])
      },
      { label: tr('pickMany'), id: 'pick', icon: <ListChecks />, run: () => pick(t.id) },
      '-',
      {
        label: tr(t.archived ? 'restore' : 'archive'),
        id: 'archive',
        icon: t.archived ? <ArchiveRestore /> : <Archive />,
        run: () => void organize(t, { archived: !t.archived })
      },
      {
        label: tr('deleteIt'),
        id: 'delete',
        icon: <Trash2 />,
        danger: true,
        run: () => void tidy(run, [t], 'remove', everyone())
      }
    ])
  const addMenu = (e: React.MouseEvent) =>
    openMenu(e, [
      { label: tr('open'), id: 'openFolder', icon: <FolderPlus />, run: () => void run('folder') },
      { label: tr('cloneRepo'), id: 'cloneRepo', icon: <Link2 />, run: () => setGathering('clone') },
      { label: tr('newProject'), id: 'newProject', icon: <Folder />, run: () => setGathering('make') },
      { label: tr('addMany'), id: 'addMany', icon: <Boxes />, run: () => setGathering('many') }
    ])
  const orderMenu = (e: React.MouseEvent) => {
    const names = {
      recent: 'foldersRecent',
      name: 'foldersName',
      hand: 'foldersHand'
    }
    const talks = { made: 'talksMade', recent: 'talksRecent', name: 'talksName' }
    if (!development)
      return openMenu(
        e,
        (['recent', 'name'] as const).map((x) => ({
          label: tr(x === 'recent' ? 'chatsByDay' : 'talksName'),
          id: 'chats-' + x,
          checked: order.chats === x,
          run: () => changeOrder({ chats: x })
        }))
      )
    openMenu(e, [
      ...(view === 'tree'
        ? ([
            ...folderOrders.map((x) => ({
              label: tr(names[x]),
              id: 'folders-' + x,
              checked: order.folders === x,
              run: () =>
                changeOrder(x === 'hand' && !order.hand.length ? { folders: x, hand: repos } : { folders: x })
            })),
            '-',
            ...talkOrders.map((x) => ({
              label: tr(talks[x]),
              id: 'talks-' + x,
              checked: order.talks === x,
              run: () => changeOrder({ talks: x })
            })),
            '-'
          ] satisfies MenuItem[])
        : []),
      {
        label: tr('showLine'),
        id: 'showLine',
        checked: order.line,
        run: () => changeOrder({ line: !order.line })
      },
      {
        label: tr('showMark'),
        id: 'showMark',
        checked: order.mark,
        run: () => changeOrder({ mark: !order.mark })
      }
    ])
  }
  const folderMenu = (e: React.MouseEvent, row: Extract<Row, { type: 'checkout' }>) => {
    const { checkout: c, sid: target } = row
    const ready = c.state === 'ready'
    openMenu(e, [
      c.state !== 'missing' && { label: tr('new'), icon: <SquarePen />, run: () => create(c.project) },
      c.state !== 'missing' && {
        label: tr('place'),
        id: 'place',
        icon: <NotebookPen />,
        run: () => props.openPlace(c.project)
      },
      ready && {
        label: tr('newWorktree'),
        id: 'newTree',
        icon: <GitBranchPlus />,
        run: () => props.newTree(c.project)
      },
      ready && {
        label: tr('hub'),
        id: 'hub',
        icon: <GitPullRequest />,
        run: () => props.openHub(c.project)
      },
      !!target &&
        c.state !== 'missing' &&
        c.state !== 'untrusted' && {
          label: tr('terminal'),
          icon: <SquareTerminal />,
          run: () => props.openTerminal(target)
        },
      c.state !== 'missing' &&
        c.state !== 'untrusted' && {
          label: tr('cmdEdit'),
          id: 'editCommands',
          icon: <Play />,
          run: () => props.editCommands(c.project)
        },
      '-',
      ...(ready && target
        ? ([
            { label: tr('fetch'), icon: <RefreshCw />, run: () => void sync(c, target, 'fetch') },
            {
              label: tr('pull'),
              icon: <ArrowDown />,
              hint: c.behind ? String(c.behind) : undefined,
              disabled: !c.upstream,
              run: () => void sync(c, target, 'pull')
            },
            {
              label: tr(c.upstream ? 'push' : 'publishBranch'),
              icon: <ArrowUp />,
              hint: c.ahead ? String(c.ahead) : undefined,
              run: () => void sync(c, target, 'push')
            },
            '-'
          ] satisfies MenuItem[])
        : []),
      { label: tr('markTree'), id: 'markTree', icon: <StickyNote />, run: () => setMarking(row) },
      { label: tr('rename'), icon: <Pencil />, run: () => setRenaming(row.key) },
      { label: tr('fullPath'), icon: <Copy />, run: () => void copy(c.root) },
      '-',
      ready &&
        !c.main && {
          label: tr('removeTree'),
          id: 'removeTree',
          icon: <Trash2 />,
          danger: true,
          run: () => setRemoving(c.project)
        }
    ])
  }
  function focusRow(index: number) {
    if (index < 0 || index >= rows.length) return
    windowed.scrollToIndex(index)
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLElement>(`[data-row="${index}"] .rowMain`)?.focus()
    )
  }
  function navigate(e: React.KeyboardEvent, index: number) {
    if (renaming) return
    const row = rows[index]
    const step = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: rows.length - 1 }[e.key]
    const repo = repoOf(row)
    if (e.altKey && repo && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      const at = repos.indexOf(repo)
      const before = e.key === 'ArrowUp' ? repos[at - 1] : (repos[at + 2] ?? null)
      if (before !== undefined && (e.key === 'ArrowUp' || at < repos.length - 1)) {
        put(repo, before)
        const button = e.currentTarget
        requestAnimationFrame(() => button.querySelector<HTMLElement>('.rowMain')?.focus())
      }
      return
    }
    if (step !== undefined) {
      e.preventDefault()
      const next = rows[step]
      if (e.shiftKey && row.type === 'thread' && next?.type === 'thread') {
        if (!picked) anchor.current = row.thread.id
        pick(next.thread.id, true)
      }
      return focusRow(step)
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && 'folded' in row) {
      e.preventDefault()
      if (row.folded === (e.key === 'ArrowRight')) fold(row.key)
      return
    }
    if (e.key === 'F2' && (row.type === 'thread' || row.type === 'checkout')) setRenaming(row.key)
    if ((e.key === 'Delete' || e.key === 'Backspace') && row.type === 'thread' && !row.thread.archived) {
      e.preventDefault()
      if (picked?.size) void doMany('archive')
      else void organize(row.thread, { archived: true })
    }
  }
  return (
    <>
      <label className="sideSearch">
        <Search />
        <input
          ref={search}
          type="search"
          placeholder={tr('filterChats')}
          aria-label={tr('filterChats')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.stopPropagation()
              setQuery('')
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              focusRow(0)
            }
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              const first = rows.find((x) => x.type === 'thread')
              if (first) select(first.thread.id)
            }
          }}
        />
        {query && (
          <button
            className="iconButton"
            title={tr('reset')}
            onClick={() => {
              setQuery('')
              search.current?.focus()
            }}
          >
            <X />
          </button>
        )}
      </label>
      <div className="sideActions">
        <button
          className="newChat"
          data-id="newChat"
          disabled={!snapshot.t}
          title={tr('new')}
          onClick={() => snapshot.t && create(snapshot.t.project)}
        >
          <SquarePen />
          <span className="clip">{tr('new')}</span>
        </button>
        {development && (
          <button
            className="sideIcon"
            data-id="newWorktree"
            title={tr('newWorktree')}
            disabled={!checkouts.list.some((x) => x.project === snapshot.t?.project && x.state === 'ready')}
            onClick={() => snapshot.t && props.newTree(snapshot.t.project)}
          >
            <GitBranchPlus />
          </button>
        )}
        <button className="sideIcon" data-id="addFolder" title={tr('addFolder')} onClick={addMenu}>
          <FolderPlus />
        </button>
      </div>
      <BotList
        {...{ snapshot, run, query }}
        open={props.openBot}
        create={props.newBot}
        openRoom={props.openRoom}
        putRoom={props.putRoom}
        today={props.showToday}
        current={props.today}
      />
      <div className="sideFilter">
        {development ? (
          <div className="segments" role="group" aria-label={tr('projects')}>
            {(['tree', 'activity'] as const).map((key) => (
              <button
                key={key}
                data-view={key}
                aria-pressed={view === key}
                onClick={() => {
                  storage.setItem('develop', key)
                  setView(key)
                }}
              >
                {tr(key === 'tree' ? 'repositories' : 'activity')}
                {key === 'activity' && active > 0 && (
                  <b key={active} className="countBadge">
                    {active}
                  </b>
                )}
              </button>
            ))}
          </div>
        ) : (
          <span className="sideLabel">{tr(archived ? 'archivedList' : 'conversation')}</span>
        )}
        <span className="grow" />
        <button className="iconButton" data-id="past" title={tr('past')} onClick={props.bring}>
          <History />
        </button>
        <button className="iconButton" data-id="listOrder" title={tr('listOrder')} onClick={orderMenu}>
          <SlidersHorizontal />
        </button>
        <button
          className="iconButton"
          data-id="fold"
          title={tr(allFolded ? 'unfoldAll' : 'foldAll')}
          disabled={!groups.length}
          onClick={() => {
            const next = new Set(folded)
            for (const key of groups)
              if (allFolded) next.delete(key)
              else next.add(key)
            storeFolded(next)
          }}
        >
          {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
        </button>
        <button
          className="iconButton"
          data-id="archived"
          title={tr(archived ? 'showActive' : 'archivedList')}
          aria-pressed={archived}
          onClick={() => setArchived(!archived)}
        >
          <Archive />
        </button>
      </div>
      <div
        ref={list}
        className="sideList"
        role="list"
        aria-label={tr('projects')}
        onDragOver={(e) => {
          if (!carried || !(e.target instanceof Element)) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          const row = e.target.closest<HTMLElement>('.sideRow')
          setGap(row ? gapAt(Number(row.dataset.row)) : null)
        }}
        onDragLeave={(e) => {
          if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
            setGap(undefined)
        }}
        onDrop={(e) => {
          if (!carried) return
          e.preventDefault()
          if (gap !== undefined && gap !== carried) put(carried, gap)
          setCarried('')
          setGap(undefined)
        }}
      >
        {!rows.length && (
          <div className="sideEmpty" role="status">
            {query ? <Search /> : archived ? <Archive /> : <SquarePen />}
            <p>
              {tr(
                query ? 'noHits' : archived ? 'nothingArchived' : view === 'activity' ? 'quiet' : 'nothing'
              )}
            </p>
            {query && <button onClick={() => setQuery('')}>{tr('reset')}</button>}
          </div>
        )}
        <div
          style={{ height: windowed.getTotalSize(), position: 'relative' }}
          data-gap={!!carried && gap === null}
        >
          {windowed.getVirtualItems().map(({ index, start, key }) => {
            const row = rows[index]
            const repo = repoOf(row)
            return (
              <div
                key={key}
                role="listitem"
                data-row={index}
                className={'sideRow ' + row.type}
                style={{ transform: `translateY(${start}px)`, height: tall[row.type] }}
                onKeyDown={(e) => navigate(e, index)}
                data-gap={!!carried && !!repo && gap === repo}
                data-carried={!!repo && carried === repo}
                draggable={!!repo && !renaming}
                onDragStart={(e) => {
                  if (!repo || e.target !== e.currentTarget) return
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData(repoDrag, repo)
                  setCarried(repo)
                }}
                onDragEnd={() => {
                  setCarried('')
                  setGap(undefined)
                }}
              >
                {row.type === 'section' ? (
                  <button className="rowMain" aria-expanded={!row.folded} onClick={() => fold(row.key)}>
                    <ChevronRight className="chevron" />
                    <span>{tr(row.label)}</span>
                    <small>{row.count}</small>
                  </button>
                ) : row.type === 'repo' ? (
                  <>
                    <button
                      className="iconButton foldButton"
                      tabIndex={-1}
                      aria-label={tr('fold') + ' · ' + row.name}
                      aria-expanded={!row.folded}
                      onClick={() => fold(row.key)}
                    >
                      <ChevronRight className="chevron" />
                    </button>
                    <button
                      className="rowMain"
                      data-id="openPlace"
                      title={tr('place') + ' · ' + row.name}
                      aria-current={row.project === props.place || undefined}
                      onClick={() => props.openPlace(row.project)}
                    >
                      {row.git ? <FolderGit2 /> : <Folder />}
                      <b className="clip">{row.name}</b>
                      {row.count > 1 && <small>{row.count}</small>}
                    </button>
                    {row.git && (
                      <button
                        className="iconButton onHover"
                        data-id="openHub"
                        data-count={reviewsOf(row.project) || undefined}
                        title={
                          tr('hub') +
                          ' · ' +
                          row.name +
                          (reviewsOf(row.project)
                            ? ' · ' + tr('hubReviews') + ' ' + reviewsOf(row.project)
                            : '')
                        }
                        onClick={() => props.openHub(row.project)}
                      >
                        <GitPullRequest />
                        {reviewsOf(row.project) > 0 && <b>{reviewsOf(row.project)}</b>}
                      </button>
                    )}
                    {row.git && (
                      <button
                        className="iconButton onHover"
                        title={tr('newWorktree') + ' · ' + row.name}
                        onClick={() => props.newTree(row.project)}
                      >
                        <GitBranchPlus />
                      </button>
                    )}
                  </>
                ) : row.type === 'checkout' ? (
                  <CheckoutRow
                    row={row}
                    active={!props.place && row.checkout.project === snapshot.t?.project}
                    page={!!row.top && row.checkout.project === props.place}
                    busy={syncing === row.checkout.project}
                    renaming={renaming === row.key}
                    rename={(value) => {
                      if (value !== undefined) {
                        if (value && value !== (row.checkout.branch || folderName(row.checkout.root)))
                          storage.setItem(`alias:${row.checkout.project}`, value.slice(0, 100))
                        else storage.removeItem(`alias:${row.checkout.project}`)
                        bump(aliases + 1)
                      }
                      setRenaming('')
                    }}
                    toggle={() => fold(row.key)}
                    open={() =>
                      row.top && row.checkout.state === 'plain'
                        ? props.openPlace(row.checkout.project)
                        : row.sid
                          ? select(row.sid)
                          : create(row.checkout.project)
                    }
                    create={() => create(row.checkout.project)}
                    menu={(e) => folderMenu(e, row)}
                  />
                ) : row.type === 'unopened' ? (
                  <button
                    className="rowMain"
                    title={row.item.path}
                    onClick={async () => {
                      const next = await run('openTree', { project: row.project, path: row.item.path })
                      if (next) props.opened()
                      refresh()
                    }}
                  >
                    <GitBranch />
                    <span className="clip grow">{row.item.branch || folderName(row.item.path)}</span>
                    <small>{tr('openHere')}</small>
                  </button>
                ) : (
                  <ThreadRow
                    thread={row.thread}
                    state={row.state}
                    folder={row.folder}
                    depth={row.depth}
                    single={!development}
                    order={order}
                    picked={picked && picked.has(row.thread.id)}
                    pick={(range) => pick(row.thread.id, range)}
                    peek={(top) => peek({ thread: row.thread, state: row.state, folder: row.folder, top })}
                    leave={hide}
                    now={now}
                    active={!props.place && row.thread.id === sid}
                    finished={done.has(row.thread.id)}
                    renaming={renaming === row.key}
                    rename={(title) => {
                      if (title && title !== row.thread.title) void organize(row.thread, { title })
                      setRenaming('')
                    }}
                    startRename={() => setRenaming(row.key)}
                    select={() => select(row.thread.id)}
                    menu={(e) => threadMenu(e, row.thread)}
                    archive={() => void organize(row.thread, { archived: !row.thread.archived })}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>
      {picked && (
        <PickBar
          picked={chosen.length}
          archived={archived}
          every={visible.length > 0 && visible.every((x) => picked.has(x.id))}
          all={(on) => setPicked(new Set(on ? visible.map((x) => x.id) : []))}
          act={(act) => void doMany(act)}
          close={() => setPicked(undefined)}
        />
      )}
      {falling}
      {shown && !picked && <TalkCard {...shown} />}
      {gathering && (
        <Gather
          way={gathering}
          run={run}
          close={() => setGathering(undefined)}
          opened={() => {
            setGathering(undefined)
            props.opened()
          }}
        />
      )}
      {marking && (
        <MarkTree
          checkout={marking.checkout}
          name={marking.name}
          run={run}
          close={() => setMarking(undefined)}
          saved={() => {
            setMarking(undefined)
            refresh()
          }}
        />
      )}
      {removing > 0 && (
        <RemoveTree
          run={run}
          project={removing}
          close={() => setRemoving(0)}
          removed={() => {
            setRemoving(0)
            refresh()
          }}
        />
      )}
    </>
  )
}
/** Conversations that stopped running a moment ago, so their row can acknowledge it once. */
function useFinished(running: number[]) {
  const before = useRef(running)
  const [done, set] = useState<ReadonlySet<number>>(new Set())
  useEffect(() => {
    const ended = before.current.filter((id) => !running.includes(id))
    before.current = running
    if (!ended.length) return
    set(new Set(ended))
    const timer = setTimeout(() => set(new Set()), 1600)
    return () => clearTimeout(timer)
  }, [running.join()])
  return done
}
function Rename({ value, done }: { value: string; done: (value?: string) => void }) {
  const cancelled = useRef(false)
  return (
    <input
      className="rowRename"
      autoFocus
      aria-label={tr('title')}
      defaultValue={value}
      maxLength={160}
      onFocus={(e) => e.target.select()}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => done(cancelled.current ? undefined : e.target.value.trim())}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') cancelled.current = true
        if (e.key === 'Escape' || e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}
function CheckoutRow({
  row,
  active,
  page,
  busy,
  renaming,
  rename,
  toggle,
  open,
  create,
  menu
}: {
  row: Extract<Row, { type: 'checkout' }>
  active: boolean
  /** Whether the page of this folder is open. */
  page: boolean
  busy: boolean
  renaming: boolean
  rename: (value?: string) => void
  toggle: () => void
  open: () => void
  create: () => void
  menu: (e: React.MouseEvent) => void
}) {
  const c = row.checkout
  const Icon =
    c.state === 'missing' ? FolderX : c.state === 'untrusted' ? Lock : c.branch ? GitBranch : Folder
  return (
    <div
      className="rowBox"
      data-active={active}
      data-page={page}
      data-state={c.state}
      data-top={row.top}
      onContextMenu={menu}
    >
      <button
        className="iconButton foldButton"
        tabIndex={-1}
        aria-label={tr('fold') + ' · ' + row.name}
        aria-expanded={!row.folded}
        onClick={toggle}
      >
        <ChevronRight className="chevron" />
      </button>
      {renaming ? (
        <Rename value={row.name} done={rename} />
      ) : (
        <button
          className="rowMain"
          title={[c.root, c.state !== 'ready' && tr(c.state), markWords(c.mark)].filter(Boolean).join(' · ')}
          onClick={open}
          aria-current={active || page || undefined}
        >
          <Icon />
          <span className="clip grow">{row.name}</span>
          <TreeMarkIcon mark={c.mark} />
          {c.operation && <small className="warnText">{tr(c.operation)}</small>}
          {row.folded && row.state !== 'done' && row.state !== 'new' && <StateMark state={row.state} />}
          {c.conflicts > 0 ? (
            <small className="warnText">{tr('conflict')}</small>
          ) : (
            c.changes > 0 && (
              <small className="changeCount" key={c.changes} aria-label={tr('changes') + ' ' + c.changes}>
                {c.changes}
              </small>
            )
          )}
          {busy ? (
            <RefreshCw className="spin" />
          ) : (
            <>
              {c.behind > 0 && (
                <small className="syncCount">
                  <ArrowDown />
                  {c.behind}
                </small>
              )}
              {c.ahead > 0 && (
                <small className="syncCount">
                  <ArrowUp />
                  {c.ahead}
                </small>
              )}
            </>
          )}
        </button>
      )}
      <span className="rowActions">
        {c.state !== 'missing' && (
          <button className="iconButton" title={tr('new') + ' · ' + row.name} onClick={create}>
            <Plus />
          </button>
        )}
        <button className="iconButton" data-id="checkoutMenu" title={tr('actions')} onClick={menu}>
          <Ellipsis />
        </button>
      </span>
    </div>
  )
}
function ThreadRow({
  thread: t,
  state,
  folder,
  depth,
  single,
  order,
  picked,
  pick,
  peek,
  leave,
  now,
  active,
  finished,
  renaming,
  rename,
  startRename,
  select,
  menu,
  archive
}: {
  thread: ThreadSummary
  state: State
  folder?: string
  depth: number
  /** One line, with a card for the rest. */
  single: boolean
  order: Order
  /** Nothing while no conversations are being picked. */
  picked?: boolean
  pick: (range: boolean) => void
  peek: (top: number) => void
  leave: () => void
  now: number
  active: boolean
  finished: boolean
  renaming: boolean
  rename: (value?: string) => void
  startRename: () => void
  select: () => void
  menu: (e: React.MouseEvent | React.KeyboardEvent) => void
  archive: () => void
}) {
  const line =
    state === 'waiting' ? tr('waiting') : state === 'failed' ? tr('failed') : plainLine(t.line || '')
  return (
    <div
      className="rowBox session"
      data-session={t.id}
      data-active={active}
      data-depth={depth}
      data-finished={finished}
      data-single={single}
      data-picked={picked}
      data-fresh={state === 'unread'}
      onPointerEnter={(e) =>
        single && e.pointerType !== 'touch' && peek(e.currentTarget.getBoundingClientRect().top)
      }
      onPointerLeave={leave}
      draggable={!renaming}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'copyLink'
        e.dataTransfer.setData(chatDrag, String(t.id))
        e.dataTransfer.setData('text/plain', t.title || tr('new'))
      }}
      onContextMenu={menu}
    >
      {renaming ? (
        <Rename value={t.title} done={rename} />
      ) : (
        <button
          className="rowMain thread"
          title={single ? undefined : [t.title || tr('new'), providerName(t.provider), tr(state)].join(' · ')}
          aria-current={active || undefined}
          aria-pressed={picked}
          onClick={(e) => {
            if (e.shiftKey || e.metaKey || e.ctrlKey || picked !== undefined) pick(e.shiftKey)
            else select()
          }}
          onDoubleClick={() => picked === undefined && startRename()}
          onKeyDown={(e) => {
            if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) menu(e)
          }}
        >
          {picked !== undefined ? (
            <i className="pickBox" data-on={picked} />
          ) : single ? (
            <ProviderMark name={t.provider} />
          ) : (
            <StateMark state={state} />
          )}
          <span className="rowText">
            <span className="rowTitle">
              <span className="clip grow">{t.title || tr('new')}</span>
              {t.away && <SquareTerminal className="awayMark" aria-label={tr('ownScreen')} />}
              {t.pinned > 0 && <Pin className="pinMark" />}
              <time>
                {state === 'running' && t.since ? clock(now - t.since) : ago(t.updated, now, locale)}
              </time>
            </span>
            {!single && (order.line || order.mark) && (
              <span className="rowLine" data-state={state}>
                {order.mark && <ProviderMark name={t.provider} />}
                <span className="clip">
                  {[folder, order.line ? line || tr('startHere') : providerName(t.provider)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            )}
          </span>
          {single && state !== 'done' && state !== 'new' && <StateMark state={state} />}
        </button>
      )}
      <span className="rowActions">
        <button className="iconButton" title={tr(t.archived ? 'restore' : 'archive')} onClick={archive}>
          {t.archived ? <ArchiveRestore /> : <Archive />}
        </button>
        <button className="iconButton" data-id="threadMenu" title={tr('actions')} onClick={menu}>
          <Ellipsis />
        </button>
      </span>
    </div>
  )
}
