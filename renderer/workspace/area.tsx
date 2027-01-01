import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Boxes,
  ChevronDown,
  Columns2,
  Copy,
  File,
  FileDiff,
  FolderTree,
  GitPullRequest,
  History,
  Globe,
  Group as GroupIcon,
  HatGlasses,
  ListChecks,
  MessageSquare,
  Pin,
  Plus,
  Rows2,
  Search,
  Shapes,
  SquareTerminal,
  Ungroup,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import type { ITheme } from '@xterm/xterm'
import type { Run, Snapshot } from '../../shared/model'
import { providerName, tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu, type MenuItem } from '../shell/menu'
import { preferencesStore as storage } from '../shell/preferences'
import { chatDrag } from '../shell/drag'
import { carries, filesOf } from '../shell/dragOut'
import { Resizer } from '../shell/resizer'
import { toast } from '../shell/toast'
import { altKey, keyLabel } from '../shell/tooltip'
import { ProviderMark } from '../shell/providerMark'
import { siteName } from '../../core/browser/address'
import { firstStage } from '../browser/frames'
import { loadsInSecret, usePageAsks, usePageState } from '../browser/news'
import { Browser } from '../browser/pane'
import {
  documentKey,
  forgetDocument,
  isEdited as isUnsaved,
  useDocumentNames,
  useEdited
} from '../files/documents'
import { Editor } from '../files/editor'
import { newCanvas } from '../canvas/create'
import { isCanvas, keepAll } from '../canvas/store'
import { hasPending } from '../looks/store'
import { Explorer } from '../files/explorer'
import { SplitTerminals } from '../files/split'
import { paneName, useCalling, useWorking } from '../files/terminalNews'
import { besideOwn } from '../conversation/ownPanes'
import type { TerminalLook } from '../../shared/theme'
import { Changes } from '../git/changes'
import { PullPane, type Pull } from '../git/pull'
import { TurnPane } from '../git/turn'
import { SearchPane } from '../sessions/search'
import { SideChat } from '../sessions/sideChat'
import { WorkPanel } from '../work/work'
import { everyTalk } from '../sidebar/rows'
import * as model from './model'
import { updateArea } from './useArea'
import { ClusterHead, clusterName } from './clusters'
import { TabFinder } from './finder'
import { arrange, type Layout } from './layouts'
import { taskOf } from '../../core/work/commands'
import { commandLook } from '../work/commands'
import { docPrefix, type Area, type Tab } from './model'

type Props = {
  sid: number
  /** False while the area is put away. Terminals keep running underneath. */
  shown: boolean
  area: Area
  update: (change: (area: Area) => Area) => void
  snapshot: Snapshot
  run: Run
  theme?: ITheme
  look?: TerminalLook
  setLook: (look: TerminalLook) => void
  line?: { file: string; line?: number; at: number }
  annotate: (text: string) => void
  /** Shows a page of this computer in the browser beside the conversation. */
  browse: (port: number) => void
  jump: (id: number) => void
  openInbox: () => void
  refreshCheckouts: () => void
  tracked: boolean
  setPull: (pr?: Pull) => void
  /** The folder that arrangements of tabs are kept for. */
  home: number
  finding: boolean
  setFinding: (on: boolean) => void
}
const icons = {
  file: File,
  changes: FileDiff,
  terminal: SquareTerminal,
  browser: Globe,
  pull: GitPullRequest,
  chat: MessageSquare,
  search: Search,
  work: ListChecks,
  turn: History
}
const names = {
  changes: 'changes',
  browser: 'browser',
  pull: 'pullRequest',
  search: 'searchChat',
  work: 'evidenceWork',
  turn: 'turnChanges'
} as const
/** Numbers for new shells of a conversation, wherever it shows others already. */
export async function freshPanes(sid: number, area: Area, count = 1) {
  const live = (await window.shikaki.call('terminals').catch(() => [])).filter((x) => x.sid === sid)
  const used = [...live.map((x) => x.pane), ...besideOwn(sid)]
  const list: number[] = []
  while (list.length < count) {
    const pane = model.nextPane(area, sid, [...used, ...list])
    if (pane === undefined) break
    list.push(pane)
  }
  return list
}
/** Terminals of every conversation that works in the same folder. */
export async function liveTerminals(snapshot: Snapshot) {
  const folder = snapshot.t?.project
  const siblings = new Set(
    everyTalk(snapshot)
      .filter((t) => t.project === folder)
      .map((t) => t.id)
  )
  const list = await window.shikaki.call('terminals').catch(() => [])
  return list.filter((x) => siblings.has(x.sid))
}
const plainStage = firstStage()
/** What is dragged is named by its tab, or by this and the cluster. */
const clusterDrag = 'cluster:'
export function WorkArea(props: Props) {
  const { sid, area, update, snapshot, run } = props
  const edited = useEdited()
  const calling = useCalling()
  const working = useWorking()
  const root = useRef<HTMLElement>(null)
  const [drag, setDrag] = useState('')
  const [mark, setMark] = useState<{ group: number; before?: string; into?: string; way?: 'column' }>()
  const [dropping, setDropping] = useState(false)
  const [renaming, setRenaming] = useState('')
  /** Tabs that were chosen together, and the cluster that was just begun. */
  const [picked, setPicked] = useState<string[]>([])
  const [fresh, setFresh] = useState('')
  const wasFinding = useRef(false)
  const [size, setSize] = useState(() => {
    const saved = Number(storage.getItem('areaWidth'))
    return saved >= 25 && saved <= 75 ? saved : 48
  })
  const [treeSize, setTreeSize] = useState(() => {
    const saved = Number(storage.getItem('treeWidth'))
    return saved >= 160 && saved <= 480 ? saved : 220
  })
  const titles = useMemo(
    () => new Map(everyTalk(snapshot).map((t) => [t.id, t.title])),
    [snapshot.threads, snapshot.bots]
  )
  const documentNames = useDocumentNames()
  const label = (t: Tab) => t.title || ownName(t)
  /** What a tab is called as long as nobody gives it another name. */
  const ownName = (t: Tab) =>
    t.kind === 'file'
      ? t.file!.startsWith(docPrefix)
        ? documentNames.get(documentKey(sid, t.file!)) || tr('artifact')
        : t.file!.split('/').pop()!
      : t.kind === 'terminal'
        ? t.team !== undefined
          ? tr('team') + ' ' + (t.pane! + 1)
          : paneName(t.pane!, t.agent)
        : t.kind === 'chat'
          ? titles.get(t.sid!) || tr('conversation')
          : (t.kind === 'browser' && (t.name || siteName(t.url || ''))) ||
            tr(t.secret ? 'secretPage' : names[t.kind])
  const isEdited = (t: Tab) =>
    // A canvas is written by itself, so a mark for every stroke would only flicker.
    (t.kind === 'file' && !isCanvas(t.file!) && edited.has(documentKey(sid, t.file!))) ||
    (t.kind === 'browser' && hasPending({ sid, page: t.page ?? 0 }))
  async function close(tabs: Tab[]) {
    const drawn = new Set(tabs.flatMap((t) => (t.kind === 'file' && isCanvas(t.file!) ? [t.file!] : [])))
    if (drawn.size) await keepAll((of, file) => of === sid && drawn.has(file))
    const changed = tabs.filter((t) => isEdited(t) || (t.kind === 'file' && isUnsaved(sid, t.file!)))
    if (
      changed.length &&
      !(await verify(
        tr('discard') + '\n' + changed.map(label).join('\n'),
        true,
        tr('discardEdits'),
        tr('cancelChoice'),
        true
      ))
    )
      return
    const ids = tabs.map((t) => t.id)
    const running = new Set(
      (await window.shikaki.call('terminals').catch(() => [])).map((x) => x.sid + ':' + x.pane)
    )
    const mine = tabs.flatMap((t) =>
      t.kind === 'terminal' && t.sid === sid
        ? model.panesOf(t).flatMap((pane) => (running.has(sid + ':' + pane) ? [pane] : []))
        : []
    )
    // Closing the tab of someone else's terminal only stops showing it here.
    if (mine.length && !(await verify(tr('closeTerminal'), true, tr('close'), tr('cancelChoice'), true)))
      return
    const secrets = model.webTabs(area).filter((t) => t.secret)
    if (
      loadsInSecret() &&
      secrets.length &&
      secrets.every((t) => tabs.includes(t)) &&
      !(await verify(tr('secretDownload'), true, tr('close'), tr('cancelChoice'), true))
    )
      return
    for (const pane of mine) void window.shikaki.call('kill', { sid, pane })
    for (const t of tabs) if (t.kind === 'file') forgetDocument(sid, t.file!)
    update((a) => model.close(a, ids))
  }
  /** What a secret page opens is secret as well. */
  function openPage(url: string, front: boolean, from: Tab, secret = !!from.secret) {
    const tab = secret ? model.secretTab(url) : model.webTab(model.freshPage(area), url)
    update((a) => model.openBeside(a, tab, from.id, front))
    void run('preview', { sid, page: tab.page ?? 0, url, secret })
  }
  // Whatever way a tab went, its page has to stop with it. The page can still be brought back.
  const pages = useRef({ sid, open: new Set<number>() })
  useEffect(() => {
    const open = new Set(model.webTabs(area).map((t) => t.page ?? 0))
    if (pages.current.sid === sid)
      for (const page of pages.current.open)
        if (!open.has(page)) void window.shikaki.call('closeBrowser', { sid, page }).catch(() => undefined)
    pages.current = { sid, open }
  }, [sid, area])
  const keyed = useRef<(key: string, shift: boolean, page: number) => void>(undefined)
  keyed.current = (key, shift, page) => {
    const tab = model.webTabs(area).find((t) => (t.page ?? 0) === page)
    if (key === 't') update((a) => (shift ? model.reopen(a) : model.openWeb(a)))
    if (key === 'n') update((a) => model.openWeb(a, undefined, true))
    if (key === 'a') props.setFinding(true)
    if (key === 'w' && tab && !tab.pinned) void close([tab])
  }
  useEffect(
    () =>
      window.shikaki.listen((...[kind, data]) => {
        if (kind === 'pageKey' && !data.app && data.sid === sid)
          keyed.current?.(data.key, data.shift, data.page)
      }),
    [sid]
  )
  const openFile = (file: string) => update((a) => model.open(a, model.fileTab(file)))
  const openFileAt = (file: string, line?: number) => {
    openFile(file)
    if (line) document.dispatchEvent(new CustomEvent('revealLine', { detail: { file, line } }))
  }
  async function newTerminal(group?: number, agent?: string) {
    const [pane] = await freshPanes(sid, area)
    if (pane !== undefined) update((a) => model.open(a, model.terminalTab(sid, pane, agent), group))
  }
  async function openCanvas(group: number) {
    const file = await newCanvas(sid)
    if (file) update((a) => model.open(a, model.fileTab(file), group))
  }
  async function addMenu(e: React.MouseEvent, group: number) {
    const target = e.currentTarget
    const others = (await liveTerminals(snapshot)).filter(
      (x) => !model.holder(area, x.sid, x.pane) && !besideOwn(x.sid).includes(x.pane)
    )
    // Those of this computer that have a screen of their own.
    const agents = snapshot.terminal.filter((name) => snapshot.detected.includes(name)).slice(0, 8)
    const tool = (kind: 'changes' | 'browser' | 'pull' | 'search' | 'work'): MenuItem => {
      const Icon = icons[kind]
      return {
        label: tr(names[kind]),
        id: 'add-' + kind,
        icon: <Icon />,
        checked: undefined,
        run: () =>
          update((a) =>
            kind === 'browser' ? model.openWeb(a, group) : model.open(a, model.toolTab(kind), group)
          )
      }
    }
    openMenu(target, [
      {
        label: tr('terminal'),
        id: 'add-terminal',
        icon: <SquareTerminal />,
        run: () => void newTerminal(group)
      },
      tool('changes'),
      tool('browser'),
      {
        label: tr('secretTab'),
        id: 'add-secret',
        icon: <HatGlasses />,
        hint: keyLabel('n', true),
        run: () => update((a) => model.openWeb(a, group, true))
      },
      tool('pull'),
      {
        label: tr('canvas'),
        id: 'add-canvas',
        icon: <Shapes />,
        run: () => void openCanvas(group)
      },
      '-',
      tool('work'),
      tool('search'),
      {
        label: tr('files'),
        icon: <FolderTree />,
        checked: area.tree || undefined,
        run: () => update((a) => ({ ...a, tree: !a.tree }))
      },
      ...(agents.length ? (['-'] as const) : []),
      ...agents.map((name) => ({
        label: tr('agentTerminal').replace('{name}', providerName(name)),
        id: 'add-agent-' + name,
        icon: <ProviderMark name={name} />,
        run: () => void newTerminal(group, name)
      })),
      ...(others.length ? (['-'] as const) : []),
      ...others.map((x) => ({
        label: (titles.get(x.sid) || tr('new')) + ' · ' + paneName(x.pane, x.agent),
        icon: <SquareTerminal />,
        run: () => update((a) => model.open(a, model.terminalTab(x.sid, x.pane, x.agent), group))
      })),
      ...(area.closed.length ? (['-'] as const) : []),
      area.closed.length > 0 && {
        label: tr('reopen') + ' · ' + label(area.closed.at(-1)!),
        id: 'reopen',
        run: () => update(model.reopen)
      }
    ])
  }
  /** Holds some tabs together. The card for its name opens at once. */
  function bundle(ids: string[]) {
    const id = crypto.randomUUID().slice(0, 8)
    const hue =
      model.hues.find((x) => !area.clusters.some((c) => c.hue === x)) ??
      model.hues[area.clusters.length % model.hues.length]
    update((a) => model.bundle(a, ids, { id, name: '', hue }))
    setPicked([])
    setFresh(id)
  }
  const clusterItems = (tabs: Tab[]): (MenuItem | false)[] => {
    const loose = tabs.filter((t) => !t.pinned)
    const ids = loose.map((t) => t.id)
    const others = area.clusters.filter((c) => !loose.every((t) => t.cluster === c.id))
    return [
      '-',
      loose.length > 0 && {
        label: tr('clusterNew'),
        id: 'clusterNew',
        icon: <GroupIcon />,
        run: () => bundle(ids)
      },
      ...(loose.length ? others.slice(0, 8) : []).map((c) => ({
        label: tr('clusterInto').replace('{name}', clusterName(c)),
        id: 'into-' + c.id,
        icon: <i className="hueDot" data-hue={c.hue} />,
        run: () => {
          update((a) => ids.reduce((x, id) => model.join(x, id, c.id), a))
          setPicked([])
        }
      })),
      loose.some((t) => t.cluster) && {
        label: tr('clusterOut'),
        id: 'clusterOut',
        icon: <Ungroup />,
        run: () => {
          update((a) => ids.reduce((x, id) => model.leave(x, id), a))
          setPicked([])
        }
      }
    ]
  }
  const tabMenu = (e: React.MouseEvent, t: Tab, group: number) => {
    const tabs = area.groups[group].tabs
    const chosen = model.tabsOf(area).filter((x) => picked.includes(x.id))
    if (chosen.length > 1 && chosen.includes(t))
      return openMenu(e, [
        ...clusterItems(chosen),
        '-',
        {
          label: tr('closeChosen').replace('{n}', String(chosen.length)),
          id: 'closeChosen',
          icon: <X />,
          run: () => {
            setPicked([])
            void close(chosen)
          }
        }
      ])
    if (picked.length) setPicked([])
    openMenu(e, [
      {
        label: tr('pinned'),
        icon: <Pin />,
        checked: t.pinned || undefined,
        run: () => update((a) => model.pin(a, t.id))
      },
      t.kind !== 'chat' && { label: tr('rename'), hint: 'F2', run: () => setRenaming(t.id) },
      ...(area.groups.length > 1
        ? [
            {
              label: tr('moveOther'),
              id: 'splitTab',
              icon: area.way ? <Rows2 /> : <Columns2 />,
              run: () => update((a) => model.move(a, t.id, group ? 0 : 1))
            },
            {
              label: tr(area.way ? 'areaBeside' : 'areaBelow'),
              id: 'turnArea',
              icon: area.way ? <Columns2 /> : <Rows2 />,
              run: () => update((a) => ({ ...a, way: a.way ? undefined : 'column' }))
            }
          ]
        : tabs.length > 1
          ? [
              {
                label: tr('splitRight'),
                id: 'splitTab',
                icon: <Columns2 />,
                run: () => update((a) => model.split(a, t.id, undefined))
              },
              {
                label: tr('splitDown'),
                id: 'splitTabDown',
                icon: <Rows2 />,
                run: () => update((a) => model.split(a, t.id, 'column'))
              }
            ]
          : []),
      tabs.length > 1 && {
        label: tr('moveLeft'),
        hint: altKey + '←',
        icon: <ArrowLeft />,
        disabled: model.nudge(area, t.id, -1) === area,
        run: () => update((a) => model.nudge(a, t.id, -1))
      },
      tabs.length > 1 && {
        label: tr('moveRight'),
        hint: altKey + '→',
        icon: <ArrowRight />,
        disabled: model.nudge(area, t.id, 1) === area,
        run: () => update((a) => model.nudge(a, t.id, 1))
      },
      t.kind === 'file' && {
        label: tr('copy'),
        run: () => void run('copy', { code: t.file!.startsWith(docPrefix) ? label(t) : t.file! })
      },
      t.kind === 'browser' &&
        !!t.url && {
          label: tr('duplicateTab'),
          id: 'duplicateTab',
          icon: <Copy />,
          run: () => openPage(t.url!, true, t)
        },
      ...clusterItems([t]),
      '-',
      { label: tr('close'), icon: <X />, run: () => void close([t]) },
      {
        label: tr('closeOthers'),
        disabled: tabs.length < 2,
        run: () => void close(tabs.filter((x) => x !== t && !x.pinned))
      },
      { label: tr('closeAll'), id: 'closeAll', run: () => void close(tabs.filter((x) => !x.pinned)) }
    ])
  }
  const icon = (t: Tab) => {
    if (t.kind === 'browser')
      return <SiteMark sid={sid} page={t.page ?? 0} pinned={t.pinned} secret={t.secret} />
    if (model.panesOf(t).some((x) => working.has(t.sid + ':' + x)))
      return <span className="siteLoads" role="img" aria-label={tr('agentWorks')} />
    if (t.pinned) return <Pin />
    if (t.agent) return <ProviderMark name={t.agent} />
    if (t.kind === 'file' && isCanvas(t.file!)) return <Shapes />
    const task = t.kind === 'terminal' && taskOf(t.pane!)
    const Icon = task ? commandLook[task].Icon : t.file?.startsWith(docPrefix) ? Boxes : icons[t.kind]
    return <Icon />
  }
  /** Where a tab is from, for a list in which several have the same name. */
  const detail = (t: Tab) =>
    t.kind === 'file' && !t.file!.startsWith(docPrefix)
      ? t.file!.split('/').slice(0, -1).join('/')
      : t.kind === 'browser'
        ? siteName(t.url || '')
        : t.kind === 'terminal' && t.sid !== sid
          ? (titles.get(t.sid!) ?? '')
          : ''
  /** Shows a kept arrangement. What has unsaved work, runs or is secret stays open next to it. */
  async function restore(layout: Layout) {
    await keepAll((of) => of === sid)
    const running = await window.shikaki.call('terminals').catch(() => undefined)
    const live = new Set(running?.map((x) => x.sid + ':' + x.pane))
    const stays = (t: Tab) =>
      isEdited(t) ||
      (t.kind === 'file' && isUnsaved(sid, t.file!)) ||
      (t.kind === 'terminal' && (!running || model.panesOf(t).some((x) => live.has(t.sid + ':' + x)))) ||
      !!t.secret ||
      !!t.agentPage
    const next = arrange(area, layout.area, {
      sid,
      keep: new Set(
        model
          .tabsOf(area)
          .filter(stays)
          .map((t) => t.id)
      ),
      live: (running ?? []).filter((x) => x.sid === sid).map((x) => x.pane),
      talks: new Set(titles.keys())
    })
    const shown = new Set(model.tabsOf(next).map((t) => t.id))
    for (const t of model.tabsOf(area))
      if (t.kind === 'file' && !shown.has(t.id)) forgetDocument(sid, t.file!)
    update(() => next)
    toast(tr('layoutShown') + ' · ' + layout.name, {
      kind: 'done',
      action: { label: tr('undoStep'), run: () => update(() => area) }
    })
  }
  const land = (group: number, before?: string, into?: string, way?: 'column') => {
    const cluster = drag.startsWith(clusterDrag) && drag.slice(clusterDrag.length)
    update((a) =>
      group >= a.groups.length
        ? model.split(a, cluster || drag, way, !!cluster)
        : cluster
          ? model.moveCluster(a, cluster, group, before)
          : into
            ? model.join(a, drag, into)
            : model.move(a, drag, group, before)
    )
    endDrag()
  }
  // A terminal stays mounted while its tab exists. Everything else is cheap to show again.
  const pane = (t: Tab, shown: boolean, focused: boolean) => {
    const common = { sid, run, annotate: props.annotate }
    switch (t.kind) {
      case 'terminal':
        return (
          <SplitTerminals
            key={t.id}
            sid={t.sid!}
            pane={t.pane!}
            agent={t.agent}
            team={t.team}
            split={t.split}
            change={(next) => update((a) => model.resplit(a, t.id, next))}
            fresh={(count) => freshPanes(t.sid!, area, count)}
            detach={(pane) => update((a) => model.detach(a, t.id, pane))}
            tell={props.annotate}
            browse={props.browse}
            {...{ shown, focused, run }}
            theme={props.theme}
            look={props.look}
            setLook={props.setLook}
          />
        )
      case 'changes':
        return (
          <Changes
            key={t.id}
            {...common}
            shown={shown}
            openFile={openFile}
            openPull={() => update((a) => model.open(a, model.toolTab('pull')))}
            changed={props.refreshCheckouts}
            tracked={props.tracked}
          />
        )
      case 'pull':
        return (
          <PullPane
            key={t.id}
            began={snapshot.began}
            {...common}
            shown={shown}
            openFile={openFileAt}
            update={props.setPull}
          />
        )
      case 'browser':
        return (
          <Browser
            key={sid + t.id}
            {...common}
            page={t.page ?? 0}
            kept={t.url}
            agent={t.agentPage}
            secret={t.secret}
            follow={t.follow}
            setFollow={(on) => update((a) => model.patch(a, t.id, { follow: on || undefined }))}
            shown={shown}
            openPage={(url, front, secret) => openPage(url, front, t, secret)}
            tabs={model
              .webTabs(area)
              .filter((x) => x.id !== t.id && x.url && !x.agentPage && !!x.secret === !!t.secret)
              .map((x) => ({ url: x.url!, title: x.name ?? '', page: x.page ?? 0 }))}
            goTo={(page) => {
              update((a) => model.select(a, model.webTab(page).id))
              // An empty page was only the way there.
              if (!t.url) void close([t])
            }}
            openNew={() => update((a) => model.openWeb(a))}
            close={() => void close([t])}
            stage={t.stage ?? plainStage}
            setStage={(stage) => update((a) => model.patch(a, t.id, { stage }))}
          />
        )
    }
    if (t.id !== area.groups.find((g) => g.tabs.includes(t))?.active) return null
    switch (t.kind) {
      case 'file':
        return (
          <Editor
            key={t.id}
            {...common}
            file={t.file!}
            line={props.line?.file === t.file ? props.line : undefined}
            org={snapshot.org}
            open={openFile}
            browse={(url) => openPage(url, true, t)}
            closed={() => update((a) => model.close(a, [t.id]))}
          />
        )
      case 'chat':
        return (
          <SideChat
            key={t.id}
            sid={t.sid!}
            run={run}
            select={() => {
              update((a) => model.close(a, [t.id]))
              // The two change places: what stood in the middle waits beside the other one.
              if (snapshot.threads.some((x) => x.id === sid))
                updateArea(t.sid!, (a) => model.open(a, model.chatTab(sid)))
              void run('select', { sid: t.sid! })
            }}
          />
        )
      case 'turn':
        return (
          <TurnPane
            key={t.id}
            {...common}
            turn={snapshot.turns.find((x) => x.message === t.message)}
            file={t.file}
            openFile={openFile}
            select={(file) => update((a) => model.open(a, model.turnTab(t.message!, file)))}
          />
        )
      case 'search':
        return (
          <SearchPane
            key={t.id + sid}
            {...{ sid, run, jump: props.jump }}
            room={snapshot.rooms.some((x) => x.id === sid)}
          />
        )
      case 'work':
        return (
          <div className="paneScroll" key={t.id}>
            <WorkPanel key={sid} {...{ sid, run, snapshot }} openInbox={props.openInbox} />
          </div>
        )
    }
    return null
  }
  const saved = useRef({ size, treeSize })
  saved.current = { size, treeSize }
  const resize = (percent: number) => setSize(Math.max(25, Math.min(75, percent)))
  const store = () => {
    storage.setItem('areaWidth', String(Math.round(saved.current.size * 10) / 10))
    storage.setItem('treeWidth', String(Math.round(saved.current.treeSize)))
  }
  useEffect(() => {
    for (const el of root.current?.querySelectorAll('[role=tab][aria-selected=true]') || [])
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [area])
  const endDrag = () => {
    setDrag('')
    setMark(undefined)
  }
  const hasTabs = area.groups.some((g) => g.tabs.length)
  // Beside a file there is no room for the tree in a narrow window, so it slides over the file instead.
  const [narrow, setNarrow] = useState(false)
  const [peek, setPeek] = useState(false)
  useEffect(() => {
    const box = root.current
    if (!box) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setNarrow(entry.contentRect.width < 520)
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const over = narrow && hasTabs
  const before = useRef({ sid, tree: area.tree })
  useEffect(() => {
    // The shortcut switches the setting of the wide layout. Here it opens and closes the cover.
    if (over && before.current.sid === sid && before.current.tree !== area.tree) setPeek((x) => !x)
    before.current = { sid, tree: area.tree }
  }, [sid, area.tree, over])
  const treeShown = over ? peek : area.tree
  const toggleTree = () => (over ? setPeek(!peek) : update((a) => ({ ...a, tree: !a.tree })))
  return (
    <div className="areaBox" hidden={!props.shown} style={{ flexBasis: size + '%' }}>
      <Resizer
        className="areaHandle"
        value={size}
        min={25}
        max={75}
        move={(x) => {
          const left = document.querySelector('.center')?.getBoundingClientRect().left || 0
          resize(((innerWidth - x) / (innerWidth - left)) * 100)
        }}
        nudge={(by) => {
          resize(size - by * 3)
          setTimeout(store)
        }}
        reset={() => {
          setSize(48)
          storage.setItem('areaWidth', '48')
        }}
        done={store}
      />
      <section
        ref={root}
        className="workArea"
        aria-label={tr('workArea')}
        data-split={area.groups.length > 1}
        data-dropping={dropping}
        onDragOver={(e) => {
          if (drag || !(e.dataTransfer.types.includes(chatDrag) || carries(e.dataTransfer, sid))) return
          e.preventDefault()
          e.dataTransfer.dropEffect = e.dataTransfer.types.includes(chatDrag) ? 'link' : 'copy'
          setDropping(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
        }}
        onDrop={(e) => {
          if (drag) return
          setDropping(false)
          const chat = Number(e.dataTransfer.getData(chatDrag))
          if (chat && chat !== sid) update((a) => model.open(a, model.chatTab(chat)))
          for (const file of filesOf(e.dataTransfer, sid)) openFile(file)
        }}
      >
        {treeShown && (
          <div
            className="treeDrawer"
            data-over={over}
            style={{ width: hasTabs ? treeSize : '100%' }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && over) setPeek(false)
            }}
          >
            <Explorer
              {...{ sid, run, org: snapshot.org }}
              active={model.current(area)?.file}
              annotate={props.annotate}
              open={(file, line) => {
                openFile(file)
                setPeek(false)
                if (line) document.dispatchEvent(new CustomEvent('revealLine', { detail: { file, line } }))
              }}
              close={(file) => update((a) => model.close(a, ['file:' + file]))}
            />
            {hasTabs && (
              <Resizer
                className="treeHandle"
                value={treeSize}
                min={160}
                max={480}
                move={(x) => {
                  const box = root.current!.getBoundingClientRect()
                  setTreeSize(Math.max(160, Math.min(480, x - box.left, box.width - 220)))
                }}
                reset={() => setTreeSize(220)}
                done={store}
              />
            )}
          </div>
        )}
        {(hasTabs || !treeShown) && (
          <div className="tabGroups" data-way={area.way}>
            {area.groups.map((g, index) => (
              <div
                key={index}
                className="tabGroup"
                data-focus={area.groups.length > 1 && area.focus === index}
                style={{
                  flexGrow: area.groups.length > 1 ? (index ? 1 - area.ratio : area.ratio) * 100 : 1
                }}
                onPointerDownCapture={(e) => {
                  // The button that opens the tree also closes it.
                  if (peek && !(e.target instanceof Element && e.target.closest('[data-id=treeToggle]')))
                    setPeek(false)
                  if (area.focus !== index) update((a) => ({ ...a, focus: index }))
                }}
              >
                <div
                  className="tabStrip"
                  data-mark={mark?.group === index && !mark.before && !mark.into}
                  onDragOver={(e) => {
                    if (!drag) return
                    e.preventDefault()
                    setMark({ group: index })
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMark(undefined)
                  }}
                  onDrop={(e) => {
                    if (!drag) return
                    e.preventDefault()
                    land(index)
                  }}
                >
                  {index === 0 && (
                    <button
                      className="stripButton"
                      data-id="treeToggle"
                      title={tr('files')}
                      aria-pressed={treeShown}
                      onClick={toggleTree}
                    >
                      <FolderTree />
                    </button>
                  )}
                  <TabRun>
                    {g.tabs.map((t, place) => {
                      const active = g.active === t.id
                      const cluster = area.clusters.find((c) => c.id === t.cluster)
                      const heads = cluster && g.tabs[place - 1]?.cluster !== cluster.id && cluster
                      const chip = !model.tucked(area, t, g.active) && (
                        <div
                          className={'tabChip' + (active ? ' on' : '') + (t.pinned ? ' pinned' : '')}
                          data-hue={cluster?.hue}
                          data-picked={picked.includes(t.id) || undefined}
                          draggable={renaming !== t.id}
                          onDragStart={(e) => {
                            setDrag(t.id)
                            e.dataTransfer.effectAllowed = 'move'
                            e.dataTransfer.setData('text/plain', label(t))
                          }}
                          onDragEnd={endDrag}
                          data-mark={mark?.before === t.id && drag !== t.id}
                          data-dragged={drag === t.id}
                          onDragOver={(e) => {
                            if (!drag) return
                            e.preventDefault()
                            e.stopPropagation()
                            const box = e.currentTarget.getBoundingClientRect()
                            const after = e.clientX > box.left + box.width / 2
                            const before = after ? g.tabs[g.tabs.indexOf(t) + 1]?.id : t.id
                            if (mark?.group !== index || mark.before !== before || mark.into)
                              setMark({ group: index, before })
                          }}
                          onDrop={(e) => {
                            if (!drag) return
                            e.preventDefault()
                            e.stopPropagation()
                            land(index, mark?.before)
                          }}
                          onContextMenu={(e) => tabMenu(e, t, index)}
                        >
                          {renaming === t.id ? (
                            <input
                              autoFocus
                              aria-label={tr('title')}
                              defaultValue={label(t)}
                              maxLength={110}
                              onFocus={(e) => e.target.select()}
                              onBlur={(e) => {
                                const typed = e.target.value.trim()
                                const title = typed === ownName(t) ? '' : typed
                                update((a) => model.rename(a, t.id, title))
                                setRenaming('')
                              }}
                              onKeyDown={(e) => {
                                e.stopPropagation()
                                if (e.nativeEvent.isComposing) return
                                if (e.key === 'Enter') e.currentTarget.blur()
                                if (e.key === 'Escape') {
                                  e.currentTarget.value = label(t)
                                  e.currentTarget.blur()
                                }
                              }}
                            />
                          ) : (
                            <button
                              role="tab"
                              aria-selected={active}
                              tabIndex={active ? 0 : -1}
                              data-tab={t.id.startsWith('file:') ? 'file' : t.kind}
                              title={
                                t.kind === 'file' && !t.file!.startsWith(docPrefix)
                                  ? t.file
                                  : t.title && t.title !== ownName(t)
                                    ? t.title + ' · ' + ownName(t)
                                    : label(t)
                              }
                              onClick={(e) => {
                                if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
                                  setPicked([])
                                  return update((a) => model.select(a, t.id))
                                }
                                // The open tab always belongs to what is chosen, as in other browsers.
                                const base = picked.length ? picked : [g.active]
                                if (!e.shiftKey)
                                  return setPicked(
                                    base.includes(t.id) && t.id !== g.active
                                      ? base.filter((x) => x !== t.id)
                                      : [...new Set([...base, t.id])]
                                  )
                                const seen = model.inSight(area, g)
                                const [a, b] = [seen.findIndex((x) => x.id === g.active), seen.indexOf(t)]
                                setPicked(seen.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id))
                              }}
                              onAuxClick={(e) => {
                                if (e.button === 1 && !t.pinned) void close([t])
                              }}
                              onDoubleClick={() => t.kind !== 'chat' && setRenaming(t.id)}
                              onKeyDown={(e) => {
                                const strip = e.currentTarget.closest('.tabStrip')
                                const list = model.inSight(area, g)
                                const at = list.indexOf(t)
                                if (e.key === 'Escape' && picked.length) {
                                  e.stopPropagation()
                                  setPicked([])
                                }
                                const next = {
                                  ArrowRight: at + 1,
                                  ArrowLeft: at - 1,
                                  Home: 0,
                                  End: list.length - 1
                                }[e.key]
                                if (e.altKey && /^Arrow(Left|Right)$/.test(e.key)) {
                                  e.preventDefault()
                                  update((a) => model.nudge(a, t.id, e.key === 'ArrowLeft' ? -1 : 1))
                                  requestAnimationFrame(() =>
                                    strip?.querySelector<HTMLElement>('[aria-selected=true]')?.focus()
                                  )
                                } else if (next !== undefined && !e.altKey) {
                                  e.preventDefault()
                                  const to = list[(next + list.length) % list.length]
                                  update((a) => model.select(a, to.id))
                                  requestAnimationFrame(() =>
                                    strip?.querySelector<HTMLElement>('[aria-selected=true]')?.focus()
                                  )
                                }
                                if (e.key === 'F2' && t.kind !== 'chat') setRenaming(t.id)
                                if (e.key === 'Delete' && !t.pinned) void close([t])
                              }}
                            >
                              {icon(t)}
                              {!t.pinned && (
                                <span className="clip" data-named={!!t.title || undefined}>
                                  {label(t)}
                                </span>
                              )}
                              {t.agentPage && !t.pinned && <i className="aiPill">AI</i>}
                              {model.panesOf(t).some((x) => calling.has(t.sid + ':' + x)) && (
                                <span className="editedDot" data-call aria-label={tr('termCalls')} />
                              )}
                              {isEdited(t) && <span className="editedDot" aria-label={tr('unsaved')} />}
                            </button>
                          )}
                          {t.kind === 'browser' && <SiteSound sid={sid} page={t.page ?? 0} run={run} />}
                          {!t.pinned && (
                            <button
                              className="closeTab"
                              tabIndex={-1}
                              title={tr('close') + ' · ' + label(t)}
                              onClick={() => close([t])}
                            >
                              <X />
                            </button>
                          )}
                        </div>
                      )
                      return (
                        <Fragment key={t.id}>
                          {heads && (
                            <ClusterHead
                              key={heads.id}
                              cluster={heads}
                              count={model.membersOf(area, heads.id).length}
                              mark={mark?.before === t.id && drag !== t.id}
                              into={mark?.into === heads.id}
                              fresh={fresh === heads.id}
                              begun={() => setFresh('')}
                              change={(more) => update((a) => model.reshape(a, heads.id, more))}
                              apart={() => update((a) => model.unbundle(a, heads.id))}
                              move={
                                area.groups.length > 1 || g.tabs.some((x) => x.cluster !== heads.id)
                                  ? () => update((a) => model.moveCluster(a, heads.id, index ? 0 : 1))
                                  : undefined
                              }
                              close={() => void close(model.membersOf(area, heads.id))}
                              onDragStart={(e) => {
                                setDrag(clusterDrag + heads.id)
                                e.dataTransfer.effectAllowed = 'move'
                                e.dataTransfer.setData('text/plain', clusterName(heads))
                              }}
                              onDragEnd={endDrag}
                              onDragOver={(e) => {
                                if (!drag) return
                                e.preventDefault()
                                e.stopPropagation()
                                const box = e.currentTarget.getBoundingClientRect()
                                const enters =
                                  !drag.startsWith(clusterDrag) && e.clientX > box.left + box.width / 3
                                const into = enters ? heads.id : undefined
                                const before = enters ? undefined : t.id
                                if (mark?.group !== index || mark.before !== before || mark.into !== into)
                                  setMark({ group: index, before, into })
                              }}
                              onDrop={(e) => {
                                if (!drag) return
                                e.preventDefault()
                                e.stopPropagation()
                                land(index, mark?.before, mark?.into)
                              }}
                            />
                          )}
                          {chip}
                        </Fragment>
                      )
                    })}
                  </TabRun>
                  <button
                    className="stripButton"
                    data-id="addTab"
                    title={tr('addTab')}
                    onClick={(e) => void addMenu(e, index)}
                  >
                    <Plus />
                  </button>
                  <button
                    className="stripButton quickAdd"
                    data-id="addShell"
                    title={tr('termNew')}
                    onClick={() => void newTerminal(index)}
                  >
                    <SquareTerminal />
                  </button>
                  <button
                    className="stripButton quickAdd"
                    data-id="addBoard"
                    title={tr('canvasNew')}
                    onClick={() => void openCanvas(index)}
                  >
                    <Shapes />
                  </button>
                  <span className="grow" />
                  {index === (area.way ? 0 : area.groups.length - 1) && (
                    <div className="stripEnd">
                      <button
                        className="stripButton"
                        data-id="tabList"
                        title={tr('tabFind')}
                        data-keys={keyLabel('a', true)}
                        aria-expanded={props.finding}
                        // The press outside of the card has closed it by the time of the click.
                        onPointerDown={() => (wasFinding.current = props.finding)}
                        onClick={(e) => props.setFinding(!e.detail || !wasFinding.current)}
                      >
                        <ChevronDown />
                      </button>
                      <button
                        className="stripButton"
                        data-id="closeArea"
                        title={tr('hideArea')}
                        onClick={() => update((a) => ({ ...a, open: false }))}
                      >
                        <X />
                      </button>
                    </div>
                  )}
                </div>
                <div className="tabBody" role="tabpanel">
                  {g.tabs.map((t) =>
                    pane(
                      t,
                      props.shown && t.id === g.active,
                      // Its new name is typed on the tab, not into the page.
                      props.shown && t.id === g.active && area.focus === index && renaming !== t.id
                    )
                  )}
                  {!g.tabs.length && (
                    <Launcher
                      open={(kind) =>
                        kind === 'terminal'
                          ? void newTerminal()
                          : update((a) =>
                              kind === 'files'
                                ? { ...a, tree: true }
                                : kind === 'browser'
                                  ? model.openWeb(a)
                                  : model.open(a, model.toolTab(kind))
                            )
                      }
                    />
                  )}
                </div>
                {index === 0 && area.groups.length > 1 && (
                  <Resizer
                    className="splitHandle"
                    lying={!!area.way}
                    value={area.ratio * 100}
                    min={20}
                    max={80}
                    move={(at) => {
                      const box = root.current!.querySelector('.tabGroups')!.getBoundingClientRect()
                      const ratio = area.way ? (at - box.top) / box.height : (at - box.left) / box.width
                      update((a) => ({ ...a, ratio: Math.max(0.2, Math.min(0.8, ratio)) }))
                    }}
                    nudge={(by) =>
                      update((a) => ({ ...a, ratio: Math.max(0.2, Math.min(0.8, a.ratio + by * 0.05)) }))
                    }
                    reset={() => update((a) => ({ ...a, ratio: 0.5 }))}
                  />
                )}
              </div>
            ))}
          </div>
        )}
        {drag &&
          area.groups.length === 1 &&
          model.tabsOf(area).length > 1 &&
          ([undefined, 'column'] as const).map((way) => (
            <div
              key={way ?? 'row'}
              className="splitTarget"
              data-way={way}
              data-on={mark?.group === 1 && mark.way === way}
              onDragOver={(e) => {
                e.preventDefault()
                if (mark?.group !== 1 || mark.way !== way) setMark({ group: 1, way })
              }}
              onDragLeave={() => setMark(undefined)}
              onDrop={(e) => {
                e.preventDefault()
                e.stopPropagation()
                land(1, undefined, undefined, way)
              }}
            >
              {way ? <Rows2 /> : <Columns2 />}
              {tr(way ? 'splitDown' : 'splitRight')}
            </div>
          ))}
        {props.finding && props.shown && (
          <TabFinder
            {...{ area, label, icon, detail, home: props.home }}
            select={(t) => update((a) => model.select(a, t.id))}
            close={(t) => void close([t])}
            reopen={(t) => update((a) => model.reopen(a, t))}
            restore={(x) => void restore(x)}
            done={() => props.setFinding(false)}
          />
        )}
      </section>
    </div>
  )
}
/** The tabs of a pane. Where some are out of sight, the edge fades, so that one sees there is more. */
function TabRun({ children }: { children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null)
  const fade = () => {
    const x = el.current
    if (!x) return
    const after = x.scrollWidth - x.clientWidth - x.scrollLeft
    x.style.setProperty('--before', Math.min(28, Math.max(0, x.scrollLeft)) + 'px')
    // Sizes are rounded and places are not, so the end may seem to be half a pixel away.
    x.style.setProperty('--after', (after < 1 ? 0 : Math.min(28, after)) + 'px')
  }
  useLayoutEffect(fade)
  useEffect(() => {
    const observer = new ResizeObserver(fade)
    observer.observe(el.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      ref={el}
      className="tabRun"
      role="tablist"
      aria-label={tr('workArea')}
      onScroll={fade}
      // A mouse with one wheel can reach the tabs that are out of sight as well.
      onWheel={(e) => {
        if (!e.deltaX && !e.shiftKey) e.currentTarget.scrollLeft += e.deltaY
      }}
    >
      {children}
    </div>
  )
}
/** The mark of a site on its tab. While it loads or waits for an answer, that is more important. */
function SiteMark({
  sid,
  page,
  pinned,
  secret
}: {
  sid: number
  page: number
  pinned?: boolean
  secret?: boolean
}) {
  const state = usePageState({ sid, page })
  if (usePageAsks({ sid, page }).length) return <span className="siteAsk" aria-label={tr('waiting')} />
  if (state?.hand)
    return <span className="siteHand" data-held={state.hand === 'held'} aria-label={tr('agentWorks')} />
  if (state?.loading) return <span className="siteLoads" aria-label={tr('loading')} />
  if (secret) return <HatGlasses />
  if (state?.icon) return <img className="siteIcon" src={state.icon} alt="" draggable={false} />
  return pinned ? <Pin /> : <Globe />
}
function SiteSound({ sid, page, run }: { sid: number; page: number; run: Run }) {
  const state = usePageState({ sid, page })
  if (!state || state.asleep || (!state.audible && !state.muted)) return null
  return (
    <button
      className="tabSound"
      tabIndex={-1}
      data-muted={state.muted}
      title={tr(state.muted ? 'soundOn' : 'soundOff')}
      onClick={() => void run('navigate', { sid, page, action: 'mute' })}
    >
      {state.muted ? <VolumeX /> : <Volume2 />}
    </button>
  )
}
function Launcher({ open }: { open: (kind: 'files' | 'changes' | 'terminal' | 'browser' | 'pull') => void }) {
  const items = {
    files: FolderTree,
    changes: FileDiff,
    terminal: SquareTerminal,
    browser: Globe,
    pull: GitPullRequest
  }
  return (
    <div className="launcher">
      {Object.entries(items).map(([key, Icon]) => (
        <button key={key} data-launch={key} onClick={() => open(key as keyof typeof items)}>
          <Icon />
          {tr(key === 'pull' ? 'pullRequest' : key)}
        </button>
      ))}
    </div>
  )
}
