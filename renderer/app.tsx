import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Command, PanelLeftClose } from 'lucide-react'
import './style.css'
import { AboutBot } from './bots/about'
import { BotItems } from './bots/items'
import { Today } from './bots/today'
import { BotRoutines } from './bots/routines'
import { CreateBot } from './bots/create'
import { BotHeader } from './bots/header'
import type { BotTab } from './bots/list'
import { Resting } from './bots/resting'
import { RoomForm, RoomHeader } from './bots/room'
import { usePageNews } from './browser/news'
import { Sources } from './conversation/sources'
import { Composer } from './conversation/composer'
import * as waiting from './conversation/waiting'
import { Conversation } from './conversation/conversation'
import { Header } from './conversation/header'
import { ChatTabs } from './conversation/tabs'
import { newCanvas } from './canvas/create'
import { buffers, restoreBuffers } from './files/documents'
import { QuitGuard } from './files/quit'
import type { Pull } from './git/pull'
import { HubPage, reviewRequest } from './git/hub'
import type { HubDetail } from '../shared/hub'
import { langs, language, locale, tr } from './i18n'
import { useTalk } from './voice/useTalk'
import { InboxPage } from './inbox/page'
import { PlacePage } from './knowledge/place'
import { treesOf } from './knowledge/placeCode'
import { useLearned } from './knowledge/learned'
import { hasScheduleDraft } from './sessions/chatSchedule'
import { addToHidden, useDraft, useDraftPersistence } from './sessions/persistence'
import type { Room } from '../shared/bots'
import { density } from '../shared/theme'
import { local } from '../core/browser/address'
import { ownPane, paneOf, type CommandKind } from '../core/work/commands'
import { init, Spacing, useTheme } from './settings/preferences'
import { UpdateBadge } from './settings/updates'
import { LaunchSide, TrustFolder } from './shell/launch'
import { useNotices } from './shell/notices'
import { BringHost } from './browser/bring'
import { LoginsHost } from './browser/logins'
import { MenuHost } from './shell/menu'
import { ModeSwitch } from './shell/modes'
import { Pages } from './shell/pages'
import { Past } from './sessions/past'
import { Palette } from './shell/palette'
import { besideOwn, changeOwnSplit, useOwnSplit } from './conversation/ownPanes'
import { leaveOwn, openOwn, OwnScreen, useCameBack } from './conversation/ownScreen'
import { splitActs, tellSplit, type SplitAct } from './files/split'
import { changeRemarks, readRemarks } from './conversation/remarks'
import { withRemarks } from '../core/text/remarks'
import { changeChosen, onlySkills, readChosen } from './skills/chosen'
import { preferencesStore as storage } from './shell/preferences'
import { Resizer } from './shell/resizer'
import { verify } from './shell/controls'
import { toast, ToastHost } from './shell/toast'
import { keyLabel, TooltipHost } from './shell/tooltip'
import { usePresence } from './shell/usePresence'
import { useShell, isGlobalPage, isPage, sidebarLimits } from './shell/useShell'
import { useStudio } from './shell/useStudio'
import { Checklist, Mark, Welcome } from './shell/welcome'
import { arrive, keep } from './organization/arrived'
import { Foot } from './sidebar/foot'
import { everyTalk, treeRows } from './sidebar/rows'
import { readOrder } from './sidebar/order'
import { Sidebar } from './sidebar/sidebar'
import { useCheckouts } from './sidebar/useCheckouts'
import { NewTree } from './sidebar/worktree'
import { CommandForm, commandMenu, useCommandNews } from './work/commands'
import { freshPanes, WorkArea } from './workspace/area'
import { useTerminalNews } from './files/terminalNews'
import * as tabs from './workspace/model'
import { readArea, updateArea, useArea } from './workspace/useArea'
import { copyNotes, takeNotes } from './notes/take'
import { seesPictures } from '../shared/attachments'
import { along, before, visit } from './workspace/trail'
import { focusWriting, takesWords } from './writing/focus'

const { call, listen } = window.shikaki
document.documentElement.dataset.platform = navigator.platform.startsWith('Mac') ? 'mac' : 'other'
type Saved = { sid: number; body: string; files: waiting.WaitingFiles; buffers: unknown }
const restored = JSON.parse(sessionStorage.getItem('workspace') || 'null') as Saved | null
if (restored) {
  restoreBuffers(restored.buffers)
  waiting.restoreFiles(restored.files)
}
waiting.beginFiles()

function App() {
  const [, setLocale] = useState(locale)
  const { snapshot, run, reload, working, failed } = useStudio()
  const shell = useShell()
  const [preferences, setPreferences] = useState(init)
  const [palette, setPalette] = useState(false)
  const [finding, setFinding] = useState(false)
  const [creating, setCreating] = useState(0)
  const [past, setPast] = useState(false)
  const [reaching, setReaching] = useState(false)
  /** The folder whose page covers the conversation. */
  const [placed, setPlace] = useState(0)
  const [today, showToday] = useState(false)
  /** The bot whose role and memory cover the conversation. */
  const [aside, setAside] = useState<{ bot: number; tab: BotTab }>()
  const [hiring, setHiring] = useState(false)
  /** The folder whose pull requests and issues cover the conversation. */
  const [hub, setHub] = useState(0)
  const [issue, setIssue] = useState<HubDetail>()
  /** The folder whose commands are being set. */
  const [commanding, setCommanding] = useState(0)
  /** The room that is being made or changed. */
  const [rooming, setRooming] = useState<{ room?: Room }>()
  const [recording, setRecording] = useState(false)
  const [sending, setSending] = useState(false)
  // Text meant for a conversation that is only now being opened.
  const pendingNote = useRef<{ sid: number; value: string }>(undefined)
  const [jumpTo, setJumpTo] = useState<{ id: number; at: number }>()
  const [line, setLine] = useState<{ file: string; line?: number; at: number }>()
  const thread = snapshot?.t ?? undefined
  const sid = thread?.id ?? 0
  const files = waiting.useFiles(sid)
  const current = useRef(0)
  const { draft, setDraft, left } = useDraft(sid, () => {
    if (restored?.sid === sid && sessionStorage.getItem('workspace')) return restored.body
    const local = storage.getItem(`draft:${sid}`)
    return storage.getItem(`unsaved:${sid}`) && local !== null ? local : (snapshot?.draft ?? local ?? '')
  })
  const { area, update } = useArea(sid)
  const ownSplit = useOwnSplit(sid)
  const folders = useMemo(() => snapshot?.projects.map((p) => p.id).join() || '', [snapshot?.projects])
  const { checkouts, refresh } = useCheckouts(folders + ':' + !!snapshot?.folderTrust?.accepted)
  const checkout = checkouts.list.find((x) => x.project === thread?.project)
  const ready = !!thread && !!snapshot?.folderTrust?.accepted
  const { pull, setPull } = usePull(sid, ready && checkout?.upstream ? checkout.branch : '')
  const annotate = (value: string) => {
    setDraft((old) => (old.trim() ? old.replace(/\s*$/, '\n\n') : '') + value + '\n')
    focusWriting()
  }

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === 'lang') setLocale(language(storage.getItem('lang') || 'ja'))
      if (event.key === 'options') setPreferences(init())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  function save(value: ReturnType<typeof init>) {
    setPreferences(value)
    storage.setItem('options', JSON.stringify(value))
  }
  const chosen = useTheme(preferences)
  const theme: typeof chosen = useMemo(
    () => (snapshot?.distributionTheme ? JSON.parse(snapshot.distributionTheme) : chosen),
    [chosen, snapshot?.distributionTheme]
  )
  const spacing = useMemo(
    () => ({ dense: density(theme.space), size: theme.size || 14 }),
    [theme.space, theme.size]
  )
  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.fontSize = spacing.size + 'px'
    root.style.setProperty('--dense', String(spacing.dense))
    for (const [key, value] of Object.entries(theme))
      if (key !== 'terminal') root.style.setProperty('--' + key, value + (key === 'space' ? 'px' : ''))
    // Shadows and native controls need to know which side of the scale the theme is on.
    root.dataset.scheme = parseInt(String(theme.bg).slice(1, 3), 16) < 128 ? 'dark' : 'light'
    document.body.classList.toggle('reduce', !!preferences.reduce)
  }, [theme, spacing, preferences.reduce])

  const visited = useRef<{ items: number[]; index: number }>({ items: [], index: -1 })
  useEffect(() => {
    current.current = sid
    if (recording) void call('voice', { lang: locale as keyof typeof langs, stop: true })
    setLine(undefined)
    setJumpTo(undefined)
    const state = visited.current
    if (sid && state.items[state.index] !== sid) {
      state.items = [...state.items.slice(0, state.index + 1), sid].slice(-100)
      state.index = state.items.length - 1
    }
    const previous = restored?.sid === sid && sessionStorage.getItem('workspace') ? restored : undefined
    const note = pendingNote.current
    if (note?.sid === sid) addToDraft(note.value)
    pendingNote.current = undefined
    if (previous) sessionStorage.removeItem('workspace')
    if (sid && !performance.getEntriesByName('chat-ready').length)
      requestAnimationFrame(() => performance.mark('chat-ready'))
    return listen((...[kind, data]) => {
      if (kind === 'note' && data.sid === sid) annotate(data.value)
      if (kind === 'attachImage') waiting.addFiles(data.sid, [data.file])
    })
  }, [sid])
  const provider = thread?.provider ?? ''
  // In a room every bot answers with its own AI.
  const blind = !!provider && !seesPictures(provider) && !snapshot?.rooms.some((x) => x.id === sid)
  const length = useRef(0)
  length.current = draft.length
  const resting = !!snapshot?.bots.find((x) => x.id === thread?.bot)?.paused
  useEffect(
    () =>
      listen((...[kind, ready]) => {
        if (kind !== 'notesReady') return
        // Without an input there is no draft to put them into.
        const taken =
          ready.sid !== sid || resting
            ? copyNotes(ready)
            : takeNotes(
                ready,
                { files: waiting.readFiles(sid), length: length.current, provider, blind },
                (text, added) => {
                  waiting.addFiles(sid, added)
                  if (!text) return
                  if (current.current === sid) annotate(text)
                  else void addToHidden(sid, text).catch(() => toast(tr('storageError'), { kind: 'error' }))
                }
              )
        void taken.catch(() => toast(tr('noteNotTaken'), { kind: 'error' }))
      }),
    [sid, resting, provider, blind]
  )
  useLayoutEffect(() => {
    // Windows draws the frame itself. It takes the side of the theme, or that of the computer without this mark.
    const mark =
      document.querySelector<HTMLMetaElement>('meta[name=theme-color]') ?? document.createElement('meta')
    if (preferences.system && !snapshot?.distributionTheme) return mark.remove()
    mark.name = 'theme-color'
    mark.content = document.documentElement.dataset.scheme === 'dark' ? '#000000' : '#ffffff'
    document.head.append(mark)
  }, [chosen, preferences.system, snapshot?.distributionTheme])
  useDraftPersistence(sid, draft, left, (text) => toast(text, { kind: 'error' }))
  useEffect(() => {
    const reveal = (e: Event) => {
      const { file, line } = (e as CustomEvent<{ file: string; line?: number }>).detail
      setLine({ file, line, at: Date.now() })
    }
    document.addEventListener('revealLine', reveal)
    return () => document.removeEventListener('revealLine', reveal)
  }, [])

  useNotices(snapshot, (id) => void run('select', { sid: id }).then(toWork))
  const learn = useLearned(run, snapshot)
  const toWork = () => {
    setPlace(0)
    setHub(0)
    showToday(false)
    setAside(undefined)
    if (shell.mode === 'inbox') shell.changeMode('chat')
  }
  function openTab(tab: tabs.Tab, toggle = false) {
    toWork()
    update((a) => (toggle && tabs.visible(a, tab.id) ? { ...a, open: false } : tabs.open(a, tab)))
  }
  function openFile(path: string) {
    const [, file, at] = /^(.*?)(?::(\d+))?$/.exec(path) || []
    const root = thread?.root.replace(/[\\/]+$/, '') || ''
    const name = file.startsWith(root) ? file.slice(root.length).replace(/^[\\/]+/, '') : file
    if (!name) return
    openTab(tabs.fileTab(name))
    if (at) setLine({ file: name, line: Number(at), at: Date.now() })
  }
  async function openTerminal(target = sid, agent?: string, team?: string) {
    if (!snapshot) return
    toWork()
    if (target !== sid) await run('select', { sid: target })
    const [pane] = await freshPanes(target, readArea(target))
    if (pane !== undefined)
      updateArea(target, (a) => tabs.open(a, tabs.terminalTab(target, pane, agent, team)))
  }
  async function showTask(target: number, task: CommandKind) {
    toWork()
    if (target !== sid) await run('select', { sid: target })
    updateArea(target, (a) => tabs.open(a, tabs.terminalTab(target, paneOf(task))))
  }
  async function launch(task: CommandKind) {
    if (!thread) return
    const kept = await run('commands', { project: thread.project })
    if (!kept) return
    if (!kept.commands[task]) return setCommanding(thread.project)
    if (await run('runCommand', { sid, task })) void showTask(sid, task)
  }
  async function browse(target: number, port: number) {
    toWork()
    if (target !== sid) await run('select', { sid: target })
    const url = `http://localhost:${port}/`
    const now = readArea(target)
    const pages = tabs.webTabs(now)
    // A page of this computer makes room for the next one. What was opened from outside stays.
    const free = pages.find((t) => t.url && local(t.url)) ?? pages.find((t) => !t.url)
    const page = free ? (free.page ?? 0) : tabs.freshPage(now)
    updateArea(target, (a) => tabs.open(a, tabs.webTab(page, url)))
    void run('preview', { sid: target, page, url })
  }
  /** Puts words into the input of a conversation, and goes there. */
  function tell(target: number, value: string) {
    if (target === current.current) {
      toWork()
      return keepDraft(value)
    }
    pendingNote.current = { sid: target, value }
    void run('select', { sid: target }).then(toWork)
  }
  const otherName = (id: number) => {
    const other = id !== current.current && snapshot && everyTalk(snapshot).find((t) => t.id === id)
    return other ? (other.title || tr('new')) + ' · ' : ''
  }
  useTerminalNews({
    name: otherName,
    show: ({ sid: target, pane, agent }) => {
      toWork()
      void (target === sid ? Promise.resolve() : run('select', { sid: target })).then(() => {
        if (pane === ownPane) return
        if (besideOwn(target).includes(pane))
          return changeOwnSplit(target, (split) => ({ ...split, chosen: pane }))
        updateArea(target, (a) => tabs.open(a, tabs.terminalTab(target, pane, agent)))
      })
    }
  })
  useCameBack({
    name: otherName,
    provider: (id) => (snapshot && everyTalk(snapshot).find((t) => t.id === id)?.provider) || '',
    show: (id) => void run('select', { sid: id }).then(toWork)
  })
  useCommandNews({
    name: otherName,
    show: (id, task) => void showTask(id, task),
    tell,
    browse: (id, port) => void browse(id, port)
  })
  usePageNews((done) =>
    toast(tr('saved') + ' · ' + done.name, {
      kind: 'done',
      action: {
        label: tr('showInFolder'),
        run: () => void run('download', { id: done.id, action: 'reveal' })
      }
    })
  )
  // Shortcuts of the app work while a page has the focus, as if they had been pressed here.
  useEffect(() => {
    const keys = [...Object.values(preferences.keys).filter(Boolean), ...'123456789']
    void call('pageKeys', { keys: [...new Set(keys)] }).catch(() => undefined)
  }, [preferences.keys])
  useEffect(
    () =>
      listen((...[kind, data]) => {
        if (kind !== 'pageKey' || !data.app) return
        const { key, shift } = data
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key, shiftKey: shift, metaKey: true, cancelable: true })
        )
      }),
    []
  )
  const front = area.open ? tabs.current(area)?.id : undefined
  useEffect(() => {
    if (front) visit(sid, front)
  }, [sid, front])
  // The menu of the app, the mark next to the clock and the key for the small window follow the settings.
  usePresence(preferences)
  const obey = useRef(execute)
  obey.current = execute
  useEffect(
    () =>
      listen((...[kind, key]) => {
        // An open dialog waits for its answer first.
        if (kind !== 'menu' || document.querySelector('dialog[open]')) return
        if (key === 'update') return void shell.navigate('settings', 'update')
        obey.current(key)
      }),
    []
  )
  // Links for joining an organization lead to where they show what they are for. That is the first
  // screen as long as nothing has been begun here, and the page of the organization after that.
  const welcome = useRef(() => {})
  const leading = useRef(false)
  welcome.current = async () => {
    if (leading.current || !snapshot) return
    leading.current = true
    try {
      if (!(await run('openedLink', {}))) return
      const first = !snapshot.projects.length && !snapshot.org
      if (await (first ? shell.navigate('') : shell.navigate('org', 'join', '', true))) {
        if (first) await run('guide', { mode: 'join' })
        // Another one may have been opened while the question about unsent words was up.
        arrive((await run('openedLink', {})) ?? '')
      } else {
        keep((await run('openedLink', {})) ?? '')
        toast(tr('linkKept'), { action: { label: tr('openIt'), run: () => void welcome.current() } })
      }
    } finally {
      leading.current = false
    }
  }
  useEffect(() => {
    if (!snapshot) return
    void welcome.current()
    return listen((...[kind]) => {
      if (kind === 'openedLink') void welcome.current()
    })
  }, [!snapshot])
  function showPages() {
    toWork()
    const own = tabs.webTabs(area)
    if (own.some((t) => tabs.visible(area, t.id))) update((a) => ({ ...a, open: false }))
    else update((a) => (own.length ? tabs.select(a, own.at(-1)!.id) : tabs.openWeb(a)))
  }
  function toggleTerminal() {
    toWork()
    const own = tabs.tabsOf(area).filter((t) => t.kind === 'terminal')
    const shown = own.find((t) => tabs.visible(area, t.id))
    if (shown) update((a) => ({ ...a, open: false }))
    else if (own.length) update((a) => tabs.select(a, own.at(-1)!.id))
    else void openTerminal()
  }
  function keepAndReload() {
    if (
      recording ||
      shell.page.name ||
      hasScheduleDraft() ||
      document.querySelector('dialog[open], .question, .queued textarea')
    ) {
      void reload()
      return toast(tr('keepForm'))
    }
    const keep = (bare: boolean) => {
      const state: Saved = { sid, body: draft, files: waiting.packFiles(sid, bare), buffers: buffers() }
      sessionStorage.setItem('workspace', JSON.stringify(state))
    }
    try {
      try {
        keep(false)
      } catch {
        // Only what the pictures look like is missing then. The files themselves are kept elsewhere.
        keep(true)
      }
      void call('reloadView')
    } catch {
      toast(tr('storageError'), { kind: 'error' })
    }
  }
  function dictate() {
    if (!snapshot?.canDictate) return
    const lang = locale as keyof typeof langs
    if (recording) return void call('voice', { lang, stop: true })
    if (talk.phase !== 'idle') return
    setRecording(true)
    void call('voice', { lang, stop: false })
      .then((text) => {
        if (text && current.current === sid) setDraft((old) => old + text)
      })
      .catch(() => toast(tr('voiceError'), { kind: 'error' }))
      .finally(() => setRecording(false))
  }
  function walk(step: number) {
    const state = visited.current
    for (let i = state.index + step; i >= 0 && i < state.items.length; i += step) {
      const next = state.items[i]
      if (snapshot && everyTalk(snapshot).some((t) => t.id === next && !t.archived)) {
        state.index = i
        void run('select', { sid: next })
        return
      }
    }
  }
  /** Goes through the folders and worktrees as the list on the left orders them, folded or not. */
  function walkTrees(step: number) {
    if (!snapshot || !thread) return
    const source = { ...snapshot, checkouts, alias: (id: number) => storage.getItem(`alias:${id}`) }
    const options = { query: '', folded: new Set<string>(), archived: false, order: readOrder() }
    const places = treeRows(source, options).flatMap((x) => (x.type === 'checkout' ? [x] : []))
    const at = places.findIndex((x) => x.checkout.project === thread.project)
    const next = places[(Math.max(at, step < 0 ? 0 : -1) + step + places.length) % places.length]
    if (!next || next.checkout.project === thread.project) return
    toWork()
    if (next.sid) void run('select', { sid: next.sid })
    else void run('create', { project: next.checkout.project })
  }
  function zoom(step: number) {
    const size = Math.max(12, Math.min(22, (preferences.theme.size || 14) + step))
    save({ ...preferences, theme: { ...preferences.theme, size } })
  }
  function execute(key: string) {
    setPalette(false)
    if (!key || !snapshot) return
    if (key === 'open') return void run('folder')
    if (key === 'past') return setPast(true)
    if (key === 'today') {
      toWork()
      return showToday(true)
    }
    if (key === 'newBot') return setHiring(true)
    if (key === 'newRoom') return setRooming({})
    if (key === 'language') {
      shell.navigate('settings')
      return requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-id=locale]')?.focus())
    }
    if (key === 'memory') return void shell.navigate('settings', 'memory')
    if (key === 'signIn') return void shell.navigate('org', 'login')
    if (isGlobalPage(key)) return void shell.navigate(isPage(key) ? key : '')
    if (key === 'sidebar') return shell.toggleSidebar()
    if (key === 'inbox') return shell.changeMode('inbox')
    if (!ready) return
    if (key.startsWith('session:')) return void run('select', { sid: Number(key.slice(8)) }).then(toWork)
    if (key.startsWith('bot:')) return openBot(Number(key.slice(4)))
    if (key.startsWith('file:')) return openFile(key.slice(5))
    if (key.startsWith('@')) {
      const command = snapshot.plugins.find((p) => '@' + p.name === key)?.command
      if (command) setDraft((old) => command + old)
      return
    }
    if (splitActs.includes(key as SplitAct)) {
      const told = () => requestAnimationFrame(() => tellSplit(key as SplitAct))
      // Where no terminal is in sight, the first one is opened to be divided.
      if (document.querySelector('.splitTerminals:not([hidden])')) return void told()
      return key.startsWith('split') ? void openTerminal() : undefined
    }
    switch (key) {
      case 'schedule':
        if (bot) return setAside({ bot: bot.id, tab: 'routines' })
        return void shell.navigate(key)
      case 'library':
        return void shell.navigate(key)
      case 'hub': {
        const main = checkouts.list.find((x) => x.repo === checkout?.repo && x.main) ?? checkout
        if (main?.state === 'ready') openHub(main.project)
        else toast(tr('notRepository'))
        return
      }
      case 'tools':
        return setReaching(true)
      case 'place':
        return openPlace(thread.project)
      case 'reload':
        return keepAndReload()
      case 'talk':
        if (!snapshot.canDictate || room || recording) return
        toWork()
        return talk.phase === 'idle' ? talk.start() : talk.end()
      case 'voice':
        return dictate()
      case 'zoomIn':
      case 'zoomOut':
        return zoom(key === 'zoomIn' ? 1 : -1)
      case 'back':
      case 'forward':
        return walk(key === 'back' ? -1 : 1)
      case 'tabLast':
      case 'tabBack':
      case 'tabForward': {
        toWork()
        const next = key === 'tabLast' ? before(sid, area) : along(sid, area, key === 'tabBack' ? -1 : 1)
        return next ? update((a) => tabs.select(a, next)) : undefined
      }
      case 'tabNextSame':
      case 'tabPreviousSame':
      case 'tabNextTerminal':
      case 'tabPreviousTerminal':
        toWork()
        return update((a) =>
          tabs.stepKind(
            a,
            key.startsWith('tabNext') ? 1 : -1,
            key.endsWith('Terminal') ? 'terminal' : undefined
          )
        )
      case 'list':
        toWork()
        shell.toggleSidebar(false)
        shell.changeMode('development')
        // The list comes into sight first, and the palette gives the focus back to where it was.
        return void setTimeout(
          () =>
            [...document.querySelectorAll<HTMLElement>('.sideList .rowBox .rowMain')]
              .sort(
                (a, b) =>
                  Number(!!b.closest('[data-active=true]')) - Number(!!a.closest('[data-active=true]'))
              )
              .at(0)
              ?.focus(),
          60
        )
      case 'previousTree':
      case 'nextTree':
        return walkTrees(key === 'previousTree' ? -1 : 1)
      case 'copySession':
        return void run('copy', { code: String(sid) }).then(() => toast(tr('copied'), { kind: 'done' }))
      case 'palette':
        return setPalette(true)
      case 'new':
        toWork()
        return void run('create', { project: thread.project })
      case 'tree':
      case 'newWorktree':
        if (checkout?.state === 'ready') setCreating(thread.project)
        else toast(tr('notRepository'))
        return
      case 'export':
        return void run('export', { sid })
      case 'files':
        toWork()
        return update((a) => (a.open && a.tree ? { ...a, tree: false } : { ...a, open: true, tree: true }))
      case 'area':
      case 'resize':
        toWork()
        return update((a) => ({
          ...a,
          open: !a.open,
          tree: a.tree || (!a.open && !tabs.tabsOf(a).length)
        }))
      case 'tabs':
        toWork()
        update((a) => ({ ...a, open: true, tree: a.tree || !tabs.tabsOf(a).length }))
        return setFinding(true)
      case 'git':
        return openTab(tabs.toolTab('changes'), true)
      case 'canvas':
        return void newCanvas(sid).then((file) => file && openFile(file))
      case 'preview':
        return showPages()
      case 'pull':
      case 'search':
      case 'work':
        return openTab(tabs.toolTab(key), true)
      case 'terminal':
        return toggleTerminal()
      case 'ownScreen':
        toWork()
        return void (snapshot.own || ownSplit ? leaveOwn(sid, snapshot.own, run) : openOwn(thread, run))
      case 'commands':
        return setCommanding(thread.project)
      case 'setupCommand':
      case 'startCommand':
      case 'testCommand':
        return void launch(key.slice(0, -7) as CommandKind)
    }
  }
  /** Opens the conversation a bot always has, or one that waits. The other tab says who it is. */
  function openBot(id: number, tab: BotTab = 'chat') {
    const bot = snapshot?.bots.find((x) => x.id === id)
    if (!bot) return
    toWork()
    if (tab !== 'chat') setAside({ bot: id, tab })
    if (thread?.bot === id) return
    const waiting = bot.chats.find((x) => !x.archived && snapshot!.waiting.includes(x.id))
    void run('select', { sid: waiting?.id ?? bot.home })
  }
  function openHub(project: number) {
    setPlace(0)
    showToday(false)
    // Reviews and issues belong to the work on code.
    if (shell.mode !== 'development') shell.changeMode('development')
    setHub(project)
  }
  async function takePull(project: number, pull: HubDetail, review: boolean) {
    const draft = review ? reviewRequest(pull) : undefined
    const taken = await run('openPull', { project, number: pull.number, sha: pull.sha, draft })
    if (!taken) return
    void refresh()
    toWork()
    if (!taken.already) return
    toast(tr('hubAlready'))
    if (draft) tell(taken.sid, draft)
  }
  function openPlace(project: number) {
    setHub(0)
    if (shell.mode === 'inbox') shell.changeMode('chat')
    showToday(false)
    setPlace(project)
  }
  async function begin(project: number, body: string) {
    const next = await run('create', { project, provider: thread?.provider })
    if (!next) return false
    setPlace(0)
    return !!(await run('send', { sid: next, body, files: [] }))
  }
  const talk = useTalk({
    sid,
    lang: locale,
    snapshot,
    // An agent that listens while it works hears it at once. Others read it when they are done.
    send: async (body) => {
      const sent = files
      const skills = readChosen(sid)
      const reaches = !!snapshot?.steers && snapshot.running.includes(sid)
      if (
        !(await run('send', {
          sid,
          body,
          interrupt: reaches,
          files: sent.map((f) => f.id),
          skills: skills.map((x) => x.ref)
        }))
      )
        return false
      changeChosen(sid, (old) => old.filter((x) => !skills.includes(x)))
      waiting.dropFiles(sid, sent)
      return true
    },
    keep: (text) => setDraft((old) => old + (old && !/\s$/.test(old) ? ' ' : '') + text)
  })
  async function send(interrupt = false, bot?: number) {
    const notes = readRemarks(sid)
    const skills = readChosen(sid)
    if (!(draft.trim() || notes.length || skills.length) || sending) return false
    const text = draft
    const target = bot ? snapshot?.bots.find((x) => x.id === bot)?.provider : undefined
    const cannot = target ? !seesPictures(target) : !bot && blind
    const pictures = files.some((x) => x.picture) && cannot
    if (pictures && !(await verify(tr('askPictures'), true, tr('sendWords')))) return false
    const sent = pictures ? files.filter((x) => !x.picture) : files
    setSending(true)
    if (!bot) talk.own.typed()
    try {
      if (
        !(await run('send', {
          sid,
          body: draft.trim() || notes.length ? withRemarks(notes, text) : onlySkills(skills),
          interrupt,
          files: sent.map((f) => f.id),
          skills: skills.map((x) => x.ref),
          bot
        }))
      )
        return false
      changeRemarks(sid, (old) => old.filter((x) => !notes.includes(x)))
      waiting.dropFiles(sid, sent)
      changeChosen(sid, (old) => old.filter((x) => !skills.includes(x)))
      if (current.current !== sid) return true
      setDraft((now) => (now === text ? '' : now))
      return true
    } finally {
      setSending(false)
    }
  }
  useLayoutEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape' && !document.querySelector(':popover-open:not(.tip, .toasts)')) {
        if (!shell.page.name) {
          if (
            !(placed || hub || today || (aside && aside.tab !== 'chat')) ||
            takesWords(document.activeElement)
          )
            return
          e.preventDefault()
          return toWork()
        }
        // Otherwise the same key would close the question that leaving may ask.
        e.preventDefault()
        return void shell.navigate('')
      }
      if (!e.ctrlKey && !e.metaKey) return
      const key = e.key.toLowerCase()
      const act = (work: () => void) => {
        e.preventDefault()
        work()
      }
      if (key === 'r') return act(() => execute('reload'))
      const bound = Object.keys(preferences.keys).find((k) => preferences.keys[k] === key)
      if (shell.page.name || !thread) {
        if (bound && isGlobalPage(bound)) act(() => execute(bound))
        return
      }
      if (e.key === 'Tab') return act(() => update((a) => (a.open ? tabs.step(a, e.shiftKey ? -1 : 1) : a)))
      if (['+', '=', '-'].includes(e.key)) return act(() => execute(e.key === '-' ? 'zoomOut' : 'zoomIn'))
      if (key === 't' && e.shiftKey) return act(() => update(tabs.reopen))
      if (key === 'a' && e.shiftKey) return act(() => execute('tabs'))
      if (key === 'n' && e.shiftKey) return act(() => update((a) => tabs.openWeb(a, undefined, true)))
      if (!e.shiftKey && /^[1-9]$/.test(e.key)) {
        if (document.activeElement?.closest('.workArea')) {
          const group = area.groups[area.focus]
          const tab = group && tabs.inSight(area, group)[Number(e.key) - 1]
          if (tab) act(() => update((a) => tabs.select(a, tab.id)))
          return
        }
        const next = snapshot?.threads.filter((x) => !x.archived)[Number(e.key) - 1]
        if (next) act(() => void run('select', { sid: next.id }))
        return
      }
      // With Shift these belong to writing on a page, wherever the focus is.
      if (bound && !(e.shiftKey && ['e', 'd'].includes(key))) act(() => execute(bound))
    }
    // With Control, the editor takes this one for its key that selects everything.
    const first = (e: KeyboardEvent) => {
      if (!e.ctrlKey || !e.shiftKey || e.key.toLowerCase() !== 'a') return
      if (!(e.target as Element).closest('.cm-editor')) return
      e.stopPropagation()
      handler(e)
    }
    const safe = () => execute('reload')
    document.addEventListener('safeReload', safe)
    window.addEventListener('keydown', first, true)
    window.addEventListener('keydown', handler)
    return () => {
      window.removeEventListener('keydown', first, true)
      window.removeEventListener('keydown', handler)
      document.removeEventListener('safeReload', safe)
    }
  })
  const jump = (id: number) => {
    toWork()
    setJumpTo({ id, at: Date.now() })
  }
  const hosts = (
    <>
      <MenuHost />
      <BringHost />
      <LoginsHost />
      <TooltipHost />
      <ToastHost />
    </>
  )
  if (!snapshot)
    return (
      <>
        {failed ? (
          <div className="loadError" role="alert">
            <p>{tr('storageError')}</p>
            <button className="primary" onClick={reload}>
              {tr('refresh')}
            </button>
          </div>
        ) : (
          <div className="boot" role="status" aria-label={tr('loading')} />
        )}
        {hosts}
      </>
    )
  const choosing =
    !thread ||
    snapshot.guide?.mode === 'choose' ||
    (!snapshot.org && ['join', 'admin'].includes(snapshot.guide?.mode || ''))
  const { mode, page, collapsed } = shell
  const inbox = mode === 'inbox' && ready && !choosing
  const place = ready && !choosing && !inbox && snapshot.projects.some((x) => x.id === placed) ? placed : 0
  const hubRepos = checkouts.list
    .filter((x) => x.state === 'ready' && x.main)
    .map((checkout) => ({ checkout, name: storage.getItem(`alias:${checkout.project}`) || checkout.name }))
  const bot = snapshot.bots.find((x) => x.id === thread?.bot)
  const room = snapshot.rooms.find((x) => x.id === sid)
  const tab: BotTab = bot && aside?.bot === bot.id ? aside.tab : 'chat'
  const manageAccounts = (provider: string) => void shell.navigate('aiAccounts', 'theme', provider)
  const busy = snapshot.running.includes(sid)
  const status = snapshot.question
    ? 'waiting'
    : busy || room?.busy.length
      ? 'running'
      : snapshot.messages.at(-1)?.role === 'failed'
        ? 'failed'
        : snapshot.messages.length
          ? 'done'
          : 'new'
  const addToDraft = (value: string) =>
    setDraft((old) => (old.trim() ? old.replace(/\s*$/, '\n\n') : '') + value + '\n')
  const keepDraft = (value: string) => {
    if (!sid || !value) return
    const repeated = draft.endsWith(value + '\n')
    if (!repeated) addToDraft(value)
    toast(tr(repeated ? 'draftAlready' : 'draftAdded'), { kind: 'done' })
  }
  return (
    <Spacing value={spacing}>
      <QuitGuard run={run} threads={everyTalk(snapshot)} />
      {palette && <Palette execute={execute} data={snapshot} keys={preferences.keys} />}
      {reaching && thread && (
        <Sources
          {...{ sid, run }}
          commands={snapshot.access === 'read' ? [] : snapshot.commands}
          close={() => setReaching(false)}
          settings={() => {
            setReaching(false)
            void shell.navigate('providers')
          }}
          use={(command) => {
            setReaching(false)
            setDraft((old) => (old.startsWith('/') ? old : command + old))
            requestAnimationFrame(() => focusWriting())
          }}
        />
      )}
      {past && (
        <Past
          {...{ snapshot, run }}
          close={() => setPast(false)}
          select={(id) => {
            setPast(false)
            void run('select', { sid: id }).then(toWork)
          }}
        />
      )}
      {hiring && (
        <CreateBot
          {...{ snapshot, run }}
          close={() => setHiring(false)}
          created={() => {
            setHiring(false)
            toWork()
          }}
        />
      )}
      {rooming && (
        <RoomForm
          {...{ snapshot, run }}
          room={rooming.room}
          close={() => setRooming(undefined)}
          done={rooming.room ? undefined : toWork}
        />
      )}
      {commanding > 0 && <CommandForm project={commanding} run={run} close={() => setCommanding(0)} />}
      {creating > 0 && (
        <NewTree
          {...{ snapshot, run, issue }}
          project={creating}
          close={() => {
            setCreating(0)
            setIssue(undefined)
          }}
          created={() => {
            setCreating(0)
            setIssue(undefined)
            void refresh()
            toWork()
          }}
        />
      )}
      <div className="progressLine" data-on={working} aria-hidden="true" />
      <div role="status" className="sr" aria-live="polite" aria-atomic="true">
        {thread && [thread.title || tr('new'), tr(status)].join(' · ')}
      </div>
      {page.name && (
        <Pages
          {...{ shell, snapshot, run, preferences, save, setLocale, draft, setDraft }}
          annotate={keepDraft}
          openAgent={(agent) => {
            void shell.navigate('').then((left) => {
              if (left) void openTerminal(sid, agent)
            })
          }}
        />
      )}
      <div className="app" data-mode={mode} data-collapsed={collapsed} hidden={!!page.name}>
        <aside
          className="sidebar"
          style={{ '--side': shell.width + 'px' } as React.CSSProperties}
          inert={collapsed && !!thread}
          data-hidden={collapsed && !!thread}
          aria-label={tr('projects')}
        >
          {thread ? (
            <>
              <div className="windowBar">
                <span className="wordmark">
                  <Mark size={17} />
                  Shikaki
                </span>
                <span className="grow" />
                <button
                  className="iconButton"
                  data-id="palette"
                  data-keys={keyLabel(preferences.keys.palette)}
                  title={tr('palette')}
                  onClick={() => execute('palette')}
                >
                  <Command />
                </button>
                <button
                  data-id="collapse"
                  className="iconButton"
                  data-keys={keyLabel(preferences.keys.sidebar)}
                  title={tr('hideSidebar')}
                  onClick={() => shell.toggleSidebar(true)}
                >
                  <PanelLeftClose />
                </button>
              </div>
              <ModeSwitch mode={mode} change={shell.changeMode} />
              <UpdateBadge hidden={!!page.name} open={() => void shell.navigate('settings', 'update')} />
              <div id="contactList" hidden={!inbox} />
              {!inbox && (
                <Sidebar
                  {...{ snapshot, run, checkouts, refresh }}
                  development={mode === 'development'}
                  newTree={setCreating}
                  bring={() => setPast(true)}
                  beside={(id) => openTab(tabs.chatTab(id))}
                  openTerminal={(id) => void openTerminal(id)}
                  editCommands={setCommanding}
                  openHub={openHub}
                  {...{ openPlace, place }}
                  opened={toWork}
                  openBot={(x, tab) => openBot(x.id, tab)}
                  newBot={() => setHiring(true)}
                  openRoom={(id) => void run('select', { sid: id }).then(toWork)}
                  putRoom={(room) => setRooming({ room })}
                  showToday={() => execute('today')}
                  today={today}
                />
              )}
              <Foot
                {...{ snapshot, execute }}
                keys={preferences.keys}
                showInbox={() => shell.changeMode('inbox')}
              />
              <Resizer
                className="sideHandle"
                value={shell.width}
                min={sidebarLimits.min}
                max={sidebarLimits.max}
                move={shell.resize}
                nudge={(by) => shell.resize(shell.width + by * 16)}
                reset={() => shell.resize(sidebarLimits.initial)}
              />
            </>
          ) : (
            <LaunchSide {...{ snapshot, run, execute, preferences, save, setLocale }} />
          )}
        </aside>
        <main className="center" data-session={sid}>
          {choosing ? (
            <Welcome {...{ snapshot, run }} bring={() => setPast(true)} />
          ) : !ready ? (
            <TrustFolder {...{ snapshot, run }} />
          ) : inbox ? (
            <InboxPage
              key={snapshot.org?.blocked ? snapshot.org.org + ':blocked' : snapshot.org?.org}
              {...{ run, sid, snapshot, collapsed }}
              sidebarKey={preferences.keys.sidebar}
              showSidebar={() => shell.toggleSidebar(false)}
              annotate={(value, target = sid) => {
                shell.changeMode('chat')
                if (target === sid) keepDraft(value)
                // The new conversation may already be on screen when its number arrives.
                else if (target === current.current) addToDraft(value)
                else pendingNote.current = { sid: target, value }
              }}
              setup={(page) => void shell.navigate(page)}
              close={() => shell.changeMode('chat')}
            />
          ) : today && snapshot.bots.length > 0 ? (
            <Today
              {...{ snapshot, run, collapsed }}
              sidebarKey={preferences.keys.sidebar}
              showSidebar={() => shell.toggleSidebar(false)}
              show={(id) => void run('select', { sid: id }).then(toWork)}
              open={(x, next) => openBot(x.id, next)}
            />
          ) : hub && hubRepos.some((x) => x.checkout.project === hub) ? (
            <HubPage
              key={hub}
              {...{ snapshot, run, collapsed }}
              project={hub}
              repos={hubRepos}
              sidebarKey={preferences.keys.sidebar}
              showSidebar={() => shell.toggleSidebar(false)}
              close={() => setHub(0)}
              change={setHub}
              startIssue={(x) => {
                setIssue(x)
                setCreating(hub)
              }}
              takePull={(x, review) => takePull(hub, x, review)}
            />
          ) : place ? (
            <PlacePage
              key={place}
              {...{ snapshot, run, collapsed }}
              project={place}
              sidebarKey={preferences.keys.sidebar}
              showSidebar={() => shell.toggleSidebar(false)}
              close={() => setPlace(0)}
              select={(id) => void run('select', { sid: id }).then(toWork)}
              begin={(body) => begin(place, body)}
              code={
                mode === 'development'
                  ? {
                      trees: treesOf(checkouts.list, place),
                      openTerminal: (id) => void openTerminal(id),
                      openHub,
                      newTree: setCreating,
                      editCommands: setCommanding,
                      create: (project) =>
                        void run('create', { project, provider: thread?.provider }).then(
                          (next) => next && toWork()
                        )
                    }
                  : undefined
              }
            />
          ) : (
            <>
              {mode === 'development' && !bot && !room && (
                <ChatTabs {...{ snapshot, run }} create={() => execute('new')} />
              )}
              {bot ? (
                <BotHeader
                  key={'bot' + bot.id}
                  {...{ bot, snapshot, thread, checkout, run, execute, collapsed, tab }}
                  keys={preferences.keys}
                  areaOpen={area.open}
                  open={(next) => setAside({ bot: bot.id, tab: next })}
                />
              ) : room ? (
                <RoomHeader
                  key={'room' + room.id}
                  {...{ room, snapshot, run, execute, collapsed }}
                  keys={preferences.keys}
                  areaOpen={area.open}
                  edit={() => setRooming({ room })}
                  open={openBot}
                />
              ) : (
                <Header
                  {...{ snapshot, thread, checkout, run, execute, collapsed, pull, jump }}
                  learn={() => void learn(sid)}
                  commands={(from) =>
                    void commandMenu(from, {
                      sid,
                      project: thread.project,
                      run,
                      launch: (task) => void launch(task),
                      show: (task) => void showTask(sid, task),
                      edit: () => setCommanding(thread.project)
                    })
                  }
                  key={sid}
                  keys={preferences.keys}
                  areaOpen={area.open}
                />
              )}
              {bot && tab === 'about' ? (
                <AboutBot
                  key={'about' + bot.id}
                  {...{ bot, snapshot, run }}
                  show={(sid) => void run('select', { sid }).then(toWork)}
                />
              ) : bot && tab === 'items' ? (
                <BotItems
                  key={'items' + bot.id}
                  {...{ bot, snapshot, run }}
                  show={(sid) => void run('select', { sid }).then(toWork)}
                />
              ) : bot && tab === 'routines' ? (
                <BotRoutines
                  key={'routines' + bot.id}
                  {...{ bot, snapshot, run }}
                  show={(sid) => void run('select', { sid }).then(toWork)}
                />
              ) : (
                <Conversation
                  key={sid + ':chat'}
                  {...{ snapshot, thread, checkout, run, jumpTo, jump, setDraft, bot, room }}
                  showAccounts={() => manageAccounts(thread.provider)}
                  open={(id) => void run('select', { sid: id }).then(toWork)}
                  checklist={
                    <Checklist
                      snapshot={snapshot}
                      run={run}
                      show={(key, section) =>
                        isPage(key) ? void shell.navigate(key, section) : execute(key)
                      }
                    />
                  }
                  showFile={openFile}
                  showTurn={(message, file) => openTab(tabs.turnTab(message, file))}
                  showChanges={() => openTab(tabs.toolTab('changes'))}
                  showSetup={() => void showTask(sid, 'setup')}
                  makeArtifact={(name, body) => {
                    const lang = /^[a-z0-9_+.-]{1,32}$/i.test(name) ? name : 'txt'
                    void run('artifacts', {
                      sid,
                      save: {
                        language: lang,
                        body,
                        title: (thread.title || tr('artifact')).slice(0, 95) + '.' + lang,
                        version: 1
                      }
                    }).then((result) => {
                      if (result?.document && current.current === sid)
                        openTab(tabs.fileTab('\0doc:' + result.document.id))
                    })
                  }}
                  own={
                    (snapshot.own || ownSplit) && (
                      <OwnScreen
                        {...{ snapshot, thread, run }}
                        own={snapshot.own}
                        split={ownSplit}
                        fresh={(count) => freshPanes(sid, area, count)}
                        tell={(text) => {
                          // The input is out of sight here. What it holds waits for the way back.
                          annotate(text)
                          toast(tr('ownKept'))
                        }}
                        browse={(port) => void browse(sid, port)}
                        theme={chosen.terminal}
                        look={preferences.terminal}
                        setLook={(terminal) => save({ ...preferences, terminal })}
                      />
                    )
                  }
                  composer={
                    bot?.paused ? (
                      <Resting {...{ bot, run }} />
                    ) : (
                      <Composer
                        {...{
                          snapshot,
                          thread,
                          room,
                          checkout,
                          run,
                          files,
                          setFiles: (change) => waiting.changeFiles(sid, change),
                          execute,
                          manageAccounts,
                          recording,
                          sending,
                          talk
                        }}
                        body={draft}
                        keys={preferences.keys}
                        foresee={!!preferences.nextWords}
                        jump={jump}
                        openFile={(file, line) => openFile(line ? file + ':' + line : file)}
                        write={setDraft}
                        send={send}
                        team={(words) => void openTerminal(sid, 'claude', words)}
                      />
                    )
                  }
                />
              )}
            </>
          )}
        </main>
        {ready && !choosing && (area.open || tabs.tabsOf(area).length > 0) && (
          <WorkArea
            key={sid}
            {...{ sid, area, update, snapshot, run, line, annotate, jump, setPull }}
            shown={area.open && !inbox && !place && !hub}
            theme={chosen.terminal}
            look={preferences.terminal}
            setLook={(terminal) => save({ ...preferences, terminal })}
            refreshCheckouts={() => void refresh()}
            tracked={!!checkout?.branch}
            openInbox={() => shell.changeMode('inbox')}
            {...{ finding, setFinding }}
            home={(checkouts.list.find((x) => x.repo === checkout?.repo && x.main) ?? thread).project}
            browse={(port) => void browse(sid, port)}
          />
        )}
      </div>
      {hosts}
    </Spacing>
  )
}
/** The pull request of the current branch, remembered while the app runs. */
const pulls = new Map<string, Pull | undefined>()
function usePull(sid: number, branch: string) {
  const key = sid + '\n' + branch
  const [, bump] = useState(0)
  useEffect(() => {
    if (!sid || !branch || pulls.has(key)) return
    const timer = setTimeout(
      () =>
        void call('pr', { sid })
          .then((value) => {
            pulls.set(key, value?.number ? value : undefined)
            bump((n) => n + 1)
          })
          .catch(() => pulls.set(key, undefined)),
      600
    )
    return () => clearTimeout(timer)
  }, [key])
  return {
    pull: branch ? pulls.get(key) : undefined,
    setPull: (value?: Pull) => {
      pulls.set(key, value?.number ? value : undefined)
      bump((n) => n + 1)
    }
  }
}
// Windows scrolls with this button wherever something can be scrolled, and then a tab or a bookmark is never told of it.
document.addEventListener('mousedown', (e) => {
  if (e.button === 1 && (e.target as Element).closest('button, [role=tab], [role=option]')) e.preventDefault()
})
createRoot(document.querySelector('#root')!).render(<App />)
