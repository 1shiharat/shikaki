import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Terminal as Xterm, type IMarker, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleX,
  Copy,
  Ellipsis,
  Globe,
  History,
  MessageSquareText,
  RotateCw,
  Search,
  Square,
  X
} from 'lucide-react'
import { ownPane, taskOf } from '../../core/work/commands'
import { fenced, longestOutput } from '../../core/text/terminal'
import { dark, usualSize, type TerminalLook } from '../../shared/theme'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu, type MenuItem } from '../shell/menu'
import { commandLook, failure, type Ended } from '../work/commands'
import { looked, paneName } from './terminalNews'
import { PastScreens } from './terminalPast'

const { call, listen } = window.shikaki
const grow = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+Shift+'
const windows = navigator.platform.startsWith('Win')
/** The usual mark for chosen text is white, which nobody sees on a light background. */
const colors = (theme: ITheme = dark.terminal): ITheme => {
  const chosen = (theme.foreground ?? '#808080') + '38'
  return { selectionBackground: chosen, selectionInactiveBackground: chosen, ...theme }
}
type Shell = 'PowerShell' | 'cmd' | 'Git Bash' | 'WSL'
type Props = {
  sid: number
  pane: number
  agent?: string
  team?: string
  /** Hidden terminals stay mounted so that no output or screen state is lost. */
  shown: boolean
  focused: boolean
  theme?: ITheme
  look?: TerminalLook
  setLook: (look: TerminalLook) => void
  run: Run
  tell: (text: string) => void
  browse: (port: number) => void
  /** What the group this terminal stands in can do with it. */
  tools?: ReactNode
  items?: (MenuItem | false)[]
  /** Its program ended while somebody could see it. */
  gone?: () => void
}
/** Where the choice in a terminal lies, in its pane. */
type Place = { left: number; top: number; bottom: number }
export function TerminalView({
  sid,
  pane,
  agent,
  team,
  shown,
  focused,
  theme,
  look = {},
  setLook,
  run,
  tell,
  browse,
  tools,
  items = [],
  gone
}: Props) {
  /** A registered command. It is begun elsewhere, and this only shows how it goes. */
  const task = taskOf(pane)
  /** The conversation itself. It begins and ends elsewhere, and what it shows needs no telling. */
  const own = pane === ownPane
  const [ended, setEnded] = useState<Ended>()
  const [port, setPort] = useState<number>()
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<{ term: Xterm; find: SearchAddon; fit: FitAddon } | null>(null)
  const [accepted, accept] = useState(false)
  const [revision, restart] = useState(0)
  const [stopped, setStopped] = useState(false)
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [shells, setShells] = useState<string[]>([])
  const [shell, setShell] = useState<Shell>('PowerShell')
  const [picked, setPicked] = useState<Place>()
  const [past, setPast] = useState(false)
  const [earlier, setEarlier] = useState(false)
  const waiting = !!agent && !own && !accepted
  const size = look.size ?? usualSize
  const sized = useRef<(by: number) => void>(undefined)
  sized.current = (by) => {
    const next = by ? Math.min(24, Math.max(9, size + by)) : undefined
    setLook({ ...look, size: next })
  }
  /** Somebody may have gone on to something else while the program began. */
  const wanted = useRef(focused)
  wanted.current = shown && focused
  const leaving = useRef(gone)
  leaving.current = gone
  const telling = useRef<() => void>(undefined)
  /** Where the found words stand. The mark moves along when the lines are broken anew. */
  const hit = useRef<IMarker>(undefined)
  const refind = useRef<() => void>(undefined)
  useEffect(() => {
    if (!agent && !task && windows) void call('shells').then(setShells)
  }, [agent, task])
  useEffect(() => {
    if (waiting) return
    const visit = async (e: MouseEvent, url: string) => {
      e.preventDefault()
      // Marking words begins and ends with the same button. It is not a visit.
      if (term.hasSelection()) return
      if (await verify(tr('visitAsk') + '\n' + url, true, tr('openOutside'))) void run('link', { url })
    }
    const term = new Xterm({
      // A program can also lay a link under other words. Without this it would want a window of its own.
      linkHandler: { activate: (e, url) => void visit(e, url) },
      screenReaderMode: true,
      fontSize: size,
      cursorStyle: look.cursor ?? 'block',
      cursorBlink: !!look.blink,
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono'),
      lineHeight: 1.24,
      scrollback: 5000,
      // Programs choose their colours for a dark screen, and some of them vanish on a light one.
      minimumContrastRatio: 4.5,
      theme: colors(theme)
    })
    const fit = new FitAddon(),
      find = new SearchAddon()
    api.current = { term, find, fit }
    term.loadAddon(find)
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon((e, url) => void visit(e, url)))
    term.attachCustomKeyEventHandler((e) => {
      // Terminals on Windows paste with this key, and copy while something is marked. Only PowerShell does so itself.
      if (windows && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        // The place of a key counts only where it writes no Latin letter. Programs that press keys give no place.
        const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.slice(3).toLowerCase()
        // Left to the page, which pastes into the field that the terminal listens to.
        if (letter === 'v') return false
        if (letter === 'c' && e.type === 'keydown' && term.hasSelection()) {
          void run('copy', { code: term.getSelection() })
          term.clearSelection()
          e.preventDefault()
          return false
        }
      }
      const shortcut = e.metaKey || (e.ctrlKey && e.shiftKey),
        key = e.key.toLowerCase()
      // With Shift, a key gives another sign on each keyboard: minus is an equals sign on a Japanese one.
      const by =
        key === '0' || e.code === 'Digit0'
          ? 0
          : ['-', '_'].includes(key) || e.code === 'Minus'
            ? -1
            : ['+', '=', ';'].includes(key)
              ? 1
              : undefined
      const handled =
        shortcut && key === 'a'
          ? () => term.selectAll()
          : shortcut && key === 'c' && term.hasSelection()
            ? () => void run('copy', { code: term.getSelection() })
            : shortcut && key === 'f'
              ? () => setFinding(true)
              : shortcut && key === 'enter' && !own && term.hasSelection()
                ? () => telling.current?.()
                : shortcut && by !== undefined
                  ? () => sized.current?.(by)
                  : undefined
      if (!handled || e.type !== 'keydown') return !handled
      handled()
      e.stopPropagation()
      e.preventDefault()
      return false
    })
    let live = true,
      ready = false
    const key = sid + ':' + pane
    const off = listen((...[type, data]) => {
      // Output that arrives before the saved screen is already part of that screen.
      if (type === 'output' && data.k === key && ready) term.write(data.value)
      if (type === 'exit' && data === key) {
        setStopped(true)
        if (ready) leaving.current?.()
      }
      if (type === 'began' && data === key) restart((n) => n + 1)
      if (type === 'ended' && data.sid === sid && data.pane === pane) setEnded(data)
      if (type === 'serving' && data.sid === sid && task === 'start') setPort(data.port)
    })
    term.open(el.current!)
    const resize = () => {
      if (el.current?.clientWidth && el.current.clientHeight) fit.fit()
    }
    const observer = new ResizeObserver(resize)
    // The choice is offered to the conversation once the mouse lets go of it.
    let held = false
    const place = () => {
      const at = term.getSelectionPosition()
      const screen = el.current?.querySelector('.xterm-screen')?.getBoundingClientRect()
      const frame = el.current?.parentElement?.getBoundingClientRect()
      if (held || !at || !screen || !frame || !term.getSelection().trim()) return setPicked(undefined)
      const line = screen.height / term.rows
      const from = at.start.y - term.buffer.active.viewportY
      const to = at.end.y - term.buffer.active.viewportY
      if (to < 0 || from >= term.rows) return setPicked(undefined)
      const x = at.start.y === at.end.y ? (at.start.x + at.end.x) / 2 : term.cols / 2
      setPicked({
        left: screen.left - frame.left + (x * screen.width) / term.cols,
        top: screen.top - frame.top + Math.max(0, from) * line,
        bottom: screen.top - frame.top + Math.min(term.rows, to + 1) * line
      })
    }
    const down = (e: PointerEvent) => {
      if (e.button || !el.current?.contains(e.target as Node)) return
      held = true
      setPicked(undefined)
    }
    const up = () => {
      if (!held) return
      held = false
      setTimeout(place)
    }
    document.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    term.onSelectionChange(place)
    term.onScroll(place)
    term.onRender(() => term.hasSelection() && place())
    // The shell may take a moment to answer. Until then the empty screen already has its size.
    resize()
    setStopped(false)
    setEnded(undefined)
    setPort(undefined)
    void run('terminal', {
      sid,
      pane,
      agent,
      accepted: !!agent,
      // Starting over begins with an empty screen, not with the same work again.
      team: revision ? team && '' : team,
      shell: !agent && shell !== 'PowerShell' ? shell : undefined
    }).then((screen) => {
      if (!live) return
      observer.observe(el.current!)
      if (screen === undefined) return setStopped(true)
      term.write(screen)
      ready = true
      void call('resize', { sid, pane, cols: term.cols, rows: term.rows })
      if (wanted.current) term.focus()
      if (task === 'start')
        void call('ports', { sid })
          .then((list) => live && setPort(list.at(-1)))
          .catch(() => undefined)
    })
    term.onData((value) => void call('input', { sid, pane, value }))
    term.onResize(({ cols, rows }) => {
      void call('resize', { sid, pane, cols, rows })
      // The search forgets the old lines during this event, so it can only look again after it.
      queueMicrotask(() => live && refind.current?.())
    })
    return () => {
      live = false
      api.current = null
      setPicked(undefined)
      document.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      off()
      observer.disconnect()
      term.dispose()
    }
  }, [sid, pane, revision, agent, waiting])
  useEffect(() => {
    if (api.current) api.current.term.options.theme = colors(theme)
  }, [theme])
  useEffect(() => {
    const now = api.current
    if (!now) return
    now.term.options.fontSize = size
    now.term.options.cursorStyle = look.cursor ?? 'block'
    now.term.options.cursorBlink = !!look.blink
    if (el.current?.clientWidth && el.current.clientHeight) now.fit.fit()
  }, [size, look.cursor, look.blink])
  // The mark on the tab goes as soon as somebody looks.
  useEffect(() => {
    if (!shown) return
    const seen = () => document.hasFocus() && looked(sid, pane)
    seen()
    window.addEventListener('focus', seen)
    return () => window.removeEventListener('focus', seen)
  }, [shown, sid, pane])
  useEffect(() => {
    if (task || own || waiting) return
    void call('screens', { sid })
      .then((x) => setEarlier(x.list.some((y) => y.pane === pane)))
      .catch(() => setEarlier(false))
  }, [sid, pane, revision, stopped])
  useEffect(() => {
    if (!shown || !focused) return
    const soon = requestAnimationFrame(() => api.current?.term.focus())
    return () => cancelAnimationFrame(soon)
  }, [shown, focused])
  if (waiting)
    return (
      <section className="blankPane" hidden={!shown}>
        <h3>{team === undefined ? tr(agent) : tr('team')}</h3>
        {team !== undefined && <p>{tr('teamHelp')}</p>}
        <p>{tr('cliWarning')}</p>
        <button className="primary" onClick={() => accept(true)}>
          {tr('allow')}
        </button>
      </section>
    )
  const pass = (text: string) => {
    const words = text.replace(/[ \t]+$/gm, '').replace(/^\n+|\n+$/g, '')
    const cut = words.length > longestOutput
    tell(
      tr(cut ? 'termToldEnd' : 'termTold').replace('{name}', paneName(pane, agent)) +
        '\n\n' +
        fenced(words.slice(-longestOutput))
    )
  }
  telling.current = () => {
    const term = api.current?.term
    if (!term?.hasSelection()) return
    pass(term.getSelection())
    term.clearSelection()
  }
  const copyPicked = () => void run('copy', { code: api.current?.term.getSelection() ?? '' })
  const again = () => (task ? void run('runCommand', { sid, task }) : restart(revision + 1))
  const succeeded = !!ended && !ended.stopped && ended.code === 0
  const failed = !!ended && !ended.stopped && ended.code !== 0
  const search = (value: string, back = false) => {
    const now = api.current
    if (!now) return
    now.find[back ? 'findPrevious' : 'findNext'](value)
    hit.current?.dispose()
    const at = now.term.getSelectionPosition(),
      { baseY, cursorY } = now.term.buffer.active
    hit.current = at && now.term.registerMarker(at.start.y - baseY - cursorY)
  }
  // A new height takes the choice away, and a new width leaves it on other words.
  // What was found is chosen again, from the line before it on.
  refind.current = () => {
    const now = api.current
    if (!finding || !query || !now) return
    const line = hit.current?.line ?? -1
    if (line > 0) now.term.select(now.term.cols - 1, line - 1, 1)
    else now.term.clearSelection()
    search(query)
  }
  return (
    <section
      className="terminalPane"
      hidden={!shown}
      data-pane={pane}
      data-owner={sid + ':' + pane}
      // The frame around the text belongs to the screen, whatever theme the rest has.
      style={{ background: (theme || dark.terminal).background }}
    >
      <div className={'paneBar ' + (task ? 'taskBar' : 'terminalBar')}>
        {task && !finding && (
          <span
            className="taskState"
            data-state={!stopped ? 'running' : failed ? 'failed' : succeeded ? 'done' : 'idle'}
            role="status"
          >
            {!stopped ? (
              <i className="spinner" />
            ) : failed ? (
              <CircleX />
            ) : succeeded ? (
              <CircleCheck />
            ) : (
              <Square />
            )}
            {!stopped
              ? tr('cmdRunning')
              : !ended
                ? tr('cmdIdle')
                : ended.stopped
                  ? tr('cmdStopped')
                  : failed
                    ? tr(commandLook[task].failed) + ` (${ended.code})`
                    : tr(task === 'test' ? 'cmdPassed' : task === 'setup' ? 'cmdReady' : 'cmdOver')}
          </span>
        )}
        {finding && (
          <label className="findBox grow">
            <Search />
            <input
              type="search"
              autoFocus
              value={query}
              aria-label={tr('search')}
              placeholder={tr('search')}
              onChange={(e) => {
                setQuery(e.target.value)
                search(e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') search(query, e.shiftKey)
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setFinding(false)
                  api.current?.term.focus()
                }
              }}
            />
          </label>
        )}
        {finding && (
          <>
            <button title={tr('previous')} onClick={() => search(query, true)}>
              <ArrowUp />
            </button>
            <button title={tr('nextHit')} onClick={() => search(query)}>
              <ArrowDown />
            </button>
            <button title={tr('close')} onClick={() => setFinding(false)}>
              <X />
            </button>
          </>
        )}
        {!finding && <span className="grow" />}
        {stopped && shells.length > 0 && !agent && (
          <select
            aria-label={tr('terminal')}
            value={shell}
            onChange={(e) => setShell(e.target.value as Shell)}
          >
            {shells.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
        {port && !stopped && (
          <button data-id="openServer" onClick={() => browse(port)}>
            <Globe />
            localhost:{port}
          </button>
        )}
        {failed && (
          <button data-id="tellFailure" onClick={() => tell(failure(ended))}>
            <MessageSquareText />
            {tr('cmdToAI')}
          </button>
        )}
        {stopped && !own && (
          <button data-id="reconnect" className={task ? undefined : 'primary'} onClick={again}>
            <RotateCw />
            {tr(task ? 'cmdAgain' : 'reconnect')}
          </button>
        )}
        {task && !stopped && (
          <button data-id="stopCommand" onClick={() => void call('kill', { sid, pane })}>
            <Square />
            {tr('stop')}
          </button>
        )}
        {earlier && !finding && (
          <button title={tr('termPast')} data-id="earlier" onClick={() => setPast(true)}>
            <History />
          </button>
        )}
        {!finding && tools}
        <button
          title={tr('actions')}
          data-id="terminalMenu"
          onClick={(e) =>
            openMenu(e, [
              ...items,
              '-',
              { label: tr('search'), id: 'termFind', icon: <Search />, run: () => setFinding(true) },
              { label: tr('clearTerm'), run: () => api.current?.term.clear() },
              {
                label: tr('copySession'),
                run: () => void run('copy', { code: sid + ':' + pane })
              },
              !own && {
                label: tr('termPast'),
                id: 'pastScreens',
                icon: <History />,
                run: () => setPast(true)
              },
              '-',
              { label: tr('termBigger'), id: 'termBigger', hint: grow + '+', run: () => sized.current?.(1) },
              {
                label: tr('termSmaller'),
                id: 'termSmaller',
                hint: grow + '−',
                run: () => sized.current?.(-1)
              },
              {
                label: tr('termUsual'),
                id: 'termUsual',
                hint: grow + '0',
                disabled: size === usualSize,
                run: () => sized.current?.(0)
              },
              !own && '-',
              !task && !own && { label: tr('reconnect'), id: 'termAgain', icon: <RotateCw />, run: again },
              !own && {
                label: tr('stop'),
                icon: <Square />,
                danger: true,
                disabled: stopped,
                run: () => void call('kill', { sid, pane })
              }
            ])
          }
        >
          <Ellipsis />
        </button>
      </div>
      <div
        className="terminalScreen"
        ref={el}
        onContextMenu={(e) => {
          const chosen = !!api.current?.term.hasSelection()
          openMenu(e, [
            !own && {
              label: tr('termTell'),
              id: 'tellPicked',
              icon: <MessageSquareText />,
              hint: grow + '⏎',
              disabled: !chosen,
              run: () => telling.current?.()
            },
            { label: tr('copy'), icon: <Copy />, hint: grow + 'C', disabled: !chosen, run: copyPicked },
            { label: tr('selectAll'), hint: grow + 'A', run: () => api.current?.term.selectAll() },
            '-',
            { label: tr('search'), icon: <Search />, hint: grow + 'F', run: () => setFinding(true) },
            { label: tr('clearTerm'), run: () => api.current?.term.clear() }
          ])
        }}
      />
      {/* While somebody searches, what is found is chosen as well, and the field must stay in sight. */}
      {picked && shown && !finding && (
        <div
          ref={(bar) => {
            if (!bar) return
            // Whatever stands at the edge, the bar beside it stays inside.
            const half = bar.offsetWidth / 2 + 6
            const room = bar.parentElement!.clientWidth - half
            bar.style.left = Math.max(half, Math.min(room, picked.left)) + 'px'
          }}
          className="pickBar"
          role="toolbar"
          aria-label={tr('pickedWords')}
          data-below={picked.top < 48}
          style={{ top: picked.top < 48 ? picked.bottom + 6 : picked.top - 6 }}
          // The choice stays while a button is pressed.
          onMouseDown={(e) => e.preventDefault()}
        >
          {!own && (
            <button data-id="tellPicked" onClick={() => telling.current?.()}>
              <MessageSquareText />
              {tr('termTell')}
            </button>
          )}
          <button data-id="copyPicked" onClick={copyPicked}>
            <Copy />
            {tr('copy')}
          </button>
        </div>
      )}
      {past && <PastScreens {...{ sid, pane, run }} close={() => setPast(false)} tell={pass} />}
    </section>
  )
}
