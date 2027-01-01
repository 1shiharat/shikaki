import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlignHorizontalDistributeCenter,
  ArrowDown,
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  ArrowUp,
  Bookmark,
  BookmarkCheck,
  Bot as BotIcon,
  Building2,
  Cable,
  CalendarClock,
  Columns2,
  Copy,
  CornerDownLeft,
  Download,
  File,
  FileCheck2,
  FileDiff,
  FolderPlus,
  FolderTree,
  GitBranchPlus,
  GitPullRequest,
  Globe,
  Grid2x2,
  History,
  Languages,
  ListTree,
  MessagesSquare,
  AudioLines,
  Maximize2,
  Mic,
  NotebookPen,
  PanelLeft,
  PanelRight,
  PanelsTopLeft,
  Puzzle,
  CircleDot,
  PackageOpen,
  Play,
  FlaskConical,
  Settings2,
  Shapes,
  RefreshCw,
  Rows2,
  Redo2,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  SquareTerminal,
  Undo2,
  UsersRound,
  ZoomIn,
  Sun,
  ZoomOut,
  Wrench
} from 'lucide-react'
import type { Snapshot } from '../../shared/model'
import { locale, tr } from '../i18n'
import { BotFace } from '../bots/face'
import { stateOf } from '../bots/list'
import { Faces, membersOf } from '../bots/room'
import { folderName, threadState } from '../sidebar/rows'
import { StateMark, ago } from '../sidebar/state'
import { splitHints, type SplitAct } from '../files/split'
import { preferencesStore as storage } from './preferences'
import { keyLabel } from './tooltip'

const actions = {
  new: SquarePen,
  newBot: BotIcon,
  newRoom: MessagesSquare,
  today: Sun,
  newWorktree: GitBranchPlus,
  open: FolderPlus,
  past: History,
  files: FolderTree,
  tabs: PanelsTopLeft,
  canvas: Shapes,
  git: FileDiff,
  terminal: SquareTerminal,
  ownScreen: SquareTerminal,
  splitRight: Columns2,
  splitDown: Rows2,
  splitFour: Grid2x2,
  paneBig: Maximize2,
  paneEven: AlignHorizontalDistributeCenter,
  paneNext: ArrowRight,
  panePrevious: ArrowLeft,
  setupCommand: PackageOpen,
  startCommand: Play,
  testCommand: FlaskConical,
  commands: Settings2,
  preview: Globe,
  pull: GitPullRequest,
  hub: CircleDot,
  search: Search,
  work: FileCheck2,
  inbox: Sparkles,
  schedule: CalendarClock,
  library: BookmarkCheck,
  place: NotebookPen,
  tools: Wrench,
  memory: Bookmark,
  sidebar: PanelLeft,
  area: PanelRight,
  back: ArrowLeft,
  forward: ArrowRight,
  tabLast: History,
  tabBack: Undo2,
  tabForward: Redo2,
  tabNextSame: ArrowRightToLine,
  tabPreviousSame: ArrowLeftToLine,
  tabNextTerminal: SquareTerminal,
  tabPreviousTerminal: SquareTerminal,
  list: ListTree,
  previousTree: ArrowUp,
  nextTree: ArrowDown,
  settings: Settings,
  aiAccounts: UsersRound,
  providers: SlidersHorizontal,
  connectors: Cable,
  org: Building2,
  language: Languages,
  export: Download,
  copySession: Copy,
  reload: RefreshCw,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  voice: Mic,
  talk: AudioLines
}
const labels: Record<string, string> = {
  sidebar: 'toggleSidebar',
  newBot: 'botNew',
  newRoom: 'roomNew',
  area: 'workArea',
  tabs: 'tabFind',
  git: 'changes',
  canvas: 'canvasNew',
  setupCommand: 'cmdRunSetup',
  startCommand: 'cmdRunStart',
  testCommand: 'cmdRunTest',
  commands: 'cmdEdit',
  splitRight: 'termSplitRight',
  splitDown: 'termSplitDown',
  splitFour: 'termSplitFour',
  paneBig: 'termBig',
  paneEven: 'termEven',
  preview: 'browser',
  pull: 'pullRequest',
  search: 'searchChat',
  work: 'evidenceWork'
}
type Item = { key: string; group: string; label: string; detail?: string; icon: ReactNode; hint?: string }
export function Palette({
  execute,
  data,
  keys
}: {
  execute: (key: string) => void
  data: Snapshot
  keys: Record<string, string>
}) {
  const box = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [filter, setFilter] = useState('')
  const [index, setIndex] = useState(0)
  const [files, setFiles] = useState<string[]>([])
  const sid = data.t?.id
  const q = filter.trim().toLowerCase()
  useEffect(() => box.current?.showModal(), [])
  useEffect(() => {
    if (!sid || q.length < 2) return setFiles([])
    let live = true
    const timer = setTimeout(
      () =>
        void window.shikaki
          .call('lookup', { sid, q })
          .then((rows) => {
            if (live) setFiles(rows.slice(0, 10).map((x) => x.file))
          })
          .catch(() => {
            if (live) setFiles([])
          }),
      140
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q, sid])
  const items = useMemo(() => {
    const now = Date.now()
    const folders = new Map(
      data.projects.map((p) => [p.id, storage.getItem(`alias:${p.id}`) || folderName(p.root)])
    )
    const words = q.split(/\s+/).filter(Boolean)
    const hit = (...text: (string | undefined)[]) => {
      const all = text.join(' ').toLowerCase()
      return words.every((x) => all.includes(x))
    }
    const chats: Item[] = data.threads
      .filter((t) => !t.archived && t.id !== sid && hit(t.title, folders.get(t.project), t.provider))
      .slice(0, q ? 12 : 5)
      .map((t) => ({
        key: 'session:' + t.id,
        group: 'conversation',
        label: t.title || tr('new'),
        detail: folders.get(t.project),
        icon: <StateMark state={threadState(t, data)} />,
        hint: ago(t.updated, now, locale)
      }))
    const bots: Item[] = data.bots
      .filter((x) => x.id !== data.t?.bot && hit(x.name, x.line, tr('bots')))
      .slice(0, q ? 12 : 4)
      .map((x) => ({
        key: 'bot:' + x.id,
        group: 'bots',
        label: x.name,
        detail: x.line,
        icon: <BotFace bot={x} state={stateOf(x, data)} size={18} />
      }))
    const rooms: Item[] = data.rooms
      .filter((x) => x.id !== sid && hit(x.title, tr('bots'), ...membersOf(x, data).map((b) => b.name)))
      .slice(0, q ? 12 : 3)
      .map((x) => ({
        key: 'session:' + x.id,
        group: 'bots',
        label: x.title,
        detail: membersOf(x, data)
          .map((b) => b.name)
          .join(' · '),
        icon: <Faces bots={membersOf(x, data)} size={13} most={2} />
      }))
    const usable = Object.entries(actions).filter(
      ([key]) =>
        (!['voice', 'talk'].includes(key) ||
          (data.canDictate && (key !== 'talk' || !data.rooms.some((x) => x.id === sid)))) &&
        // Several terminals have to be in sight before one of them can be moved to.
        (!key.startsWith('pane') ||
          !!document.querySelector('.splitTerminals[data-many=true]:not([hidden])')) &&
        // The same for the tabs of the work area.
        (!/^tab[A-Z]/.test(key) || document.querySelectorAll('.tabChip').length > 1) &&
        (key !== 'today' || data.bots.length > 0) &&
        (key !== 'newRoom' || data.bots.length > 1)
    )
    const commands: Item[] = usable
      .map(([key, Icon]) => ({
        key,
        group: 'commandGroup',
        label: tr(labels[key] || key),
        icon: <Icon />,
        hint: key === 'tabs' ? keyLabel('a', true) : (splitHints[key as SplitAct] ?? keyLabel(keys[key]))
      }))
      .filter((x) => hit(x.label, x.key))
    const plugins: Item[] = data.plugins
      .filter((p) => p.command && hit(p.name, p.command))
      .map((p) => ({
        key: '@' + p.name,
        group: 'plugins',
        label: p.name,
        detail: p.command?.slice(0, 80),
        icon: <Puzzle />
      }))
    const found: Item[] = files.map((file) => ({
      key: 'file:' + file,
      group: 'files',
      label: file.split('/').pop()!,
      detail: file.split('/').slice(0, -1).join('/'),
      icon: <File />
    }))
    return [...chats, ...bots, ...rooms, ...commands, ...(q ? found : []), ...plugins]
  }, [q, files, data, keys])
  const at = Math.min(index, Math.max(0, items.length - 1))
  const close = () => execute('')
  function step(by: number) {
    if (!items.length) return
    setIndex((at + by + items.length) % items.length)
    requestAnimationFrame(() =>
      list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
    )
  }
  return (
    <dialog
      ref={box}
      className="palette"
      aria-label={tr('palette')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="paletteBox">
        <label className="paletteInput">
          <Search />
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="paletteList"
            aria-label={tr('palette')}
            placeholder={tr('paletteHint')}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setIndex(0)
              list.current?.scrollTo(0, 0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key]
              if (by) {
                e.preventDefault()
                step(by)
              }
              if (e.key === 'Enter' && items[at]) {
                e.preventDefault()
                execute(items[at].key)
              }
            }}
          />
          <kbd>esc</kbd>
        </label>
        <div className="paletteList" id="paletteList" role="listbox" ref={list}>
          {!items.length && <p className="quiet">{tr('noHits')}</p>}
          {items.map((x, i) => (
            <div key={x.key} role="presentation">
              {items[i - 1]?.group !== x.group && <h3>{tr(x.group)}</h3>}
              <button
                role="option"
                data-command={x.key}
                aria-selected={i === at}
                tabIndex={-1}
                // A list that appears below a resting pointer is not pointed at.
                onPointerMove={(e) => (e.movementX || e.movementY) && setIndex(i)}
                onClick={() => execute(x.key)}
              >
                <span className="menuIcon">{x.icon}</span>
                <span className="clip">{x.label}</span>
                {x.detail && <small className="clip">{x.detail}</small>}
                {i === at ? <CornerDownLeft className="enterMark" /> : x.hint && <kbd>{x.hint}</kbd>}
              </button>
            </div>
          ))}
        </div>
      </div>
    </dialog>
  )
}
