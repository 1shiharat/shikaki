import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlarmClock,
  Check,
  CircleAlert,
  Ellipsis,
  Inbox,
  Link2,
  ListFilter,
  MessageSquare,
  Moon,
  PanelLeftOpen,
  PauseCircle,
  Pencil,
  Quote,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Split,
  Unplug,
  X
} from 'lucide-react'
import {
  candidates,
  exactSender,
  priority,
  reason,
  roomHeads,
  searchIntent,
  stages,
  topic,
  type Preference
} from '../../core/inbox/rooms'
import type { Run, Snapshot } from '../../shared/model'
import type { Entry, Inbox as Data } from '../../shared/integrations/inbox'
import { fmt, tr } from '../i18n'
import { TalkDialog } from '../integrations/talk/window'
import { useFeeds } from '../integrations/tools/rows'
import { useDirectory } from '../organization/data'
import { ShareNote } from '../organization/shared'
import { DayInput } from '../shell/calendar'
import { useInitialLoad } from '../shell/initialLoad'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { ProviderMark } from '../shell/providerMark'
import { toast } from '../shell/toast'
import { keyLabel } from '../shell/tooltip'
import { MailLetter } from './letter'
import {
  keyOf,
  QueueRow,
  refOf,
  senderName,
  snoozeMenu,
  stageLabel,
  useSync,
  type Apply,
  type Source
} from './queue'
import { Reply } from './reply'
import { RuleDialog } from './rule'

type Tab = 'needed' | 'unneeded' | 'later' | 'all' | (typeof stages)[number]
type Page = 'connectors' | 'settings' | 'providers' | 'org'
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable="true"]')
/** Messages to deal with on the left, one of them in the middle, and the next one after it. */
export function InboxPage({
  sid,
  snapshot,
  run,
  collapsed,
  sidebarKey,
  showSidebar,
  annotate,
  setup,
  close
}: {
  sid: number
  snapshot: Snapshot
  run: Run
  collapsed: boolean
  sidebarKey?: string
  showSidebar: () => void
  annotate: (value: string, sid?: number) => void
  setup: (page: Page) => void
  close: () => void
}) {
  const scope = snapshot.org?.org || 'personal'
  const { data, setData, placeholder } = useInitialLoad<Data>(
    () => run('inbox', { command: { action: 'list' } }),
    scope
  )
  const [services, setServices] = useState<Source[]>()
  const { feeds } = useFeeds(run)
  const accounts: Source[] | undefined = services &&
    feeds && [
      ...services,
      ...feeds.map(({ id, name }) => ({ id, config: { name, service: 'mcp' as const, allowWrite: false } }))
    ]
  const [now, tick] = useState(Date.now)
  const memory = 'contact:' + scope
  const [selection, setSelection] = useState(() => sessionStorage.getItem(memory) || '')
  const [tab, setTab] = useState<Tab>('needed')
  const [query, setQuery] = useState('')
  const [leaving, leave] = useState('')
  const [window_, openWindow] = useState<'rule' | 'share' | 'quiet' | 'join' | 'link'>()
  const [renaming, rename] = useState(false)
  const order = useRef<{ view: string; rooms: string[] }>({ view: '', rooms: [] })
  const thread = useRef<HTMLDivElement>(null)
  const settling = useRef(false)
  /** What the page knows by now, and the change that is still on its way to it. */
  const fresh = useRef(data)
  fresh.current = data
  const applying = useRef<Promise<unknown>>(undefined)
  const sync = useSync(accounts ?? [], setData)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000)
    void run('connectors', { command: { action: 'list' } }).then((list) => setServices(list || []))
    const off = window.shikaki.listen((...[kind]) => {
      if (kind === 'letters') void run('inbox', { command: { action: 'list' } }).then((x) => x && setData(x))
    })
    return () => {
      clearInterval(timer)
      off()
    }
  }, [])
  useEffect(() => sessionStorage.setItem(memory, selection), [memory, selection])
  const apply: Apply = async (command) => {
    const work = run('inbox', { command })
    applying.current = work
    const value = await work
    if (value) setData((fresh.current = value))
    return value
  }

  const all = data?.items ?? []
  const later = (x: Entry) => x.preference.snooze > now && x.preference.stage !== 'done'
  const stageOf = (x: Entry) => priority(x, x.preference, now)
  const needs = (x: Entry) => !['readonly', 'done'].includes(stageOf(x))
  const heads = roomHeads(all, now)
  const inTab = (x: Entry, at: Tab) =>
    at === 'all'
      ? true
      : at === 'later'
        ? later(x)
        : at === 'needed' || at === 'unneeded'
          ? !later(x) && needs(x) === (at === 'needed')
          : stageOf(x) === at
  const { term, continuation } = searchIntent(query)
  const threads = snapshot.threads.filter((t) => t.project === snapshot.t?.project)
  const titles = new Map(snapshot.threads.map((t) => [t.id, t.title]))
  const listed = heads.filter((x) => inTab(x, tab))
  // Reading a message must not move it away from under the pointer. Only new rooms change the order.
  const view = scope + tab
  if (order.current.view !== view || listed.some((x) => !order.current.rooms.includes(x.room)))
    order.current = { view, rooms: listed.map((x) => x.room) }
  const visible = term
    ? candidates(all, query, (x) => titles.get(x.workSession || 0) || x.preference.topic).filter(
        (x, i, found) => found.findIndex((y) => y.room === x.room) === i
      )
    : listed.sort((a, b) => order.current.rooms.indexOf(a.room) - order.current.rooms.indexOf(b.room))
  const chats =
    term && visible.length < 3
      ? threads
          .filter((t) => !visible.some((x) => x.workSession === t.id) && topic(t.title).includes(term))
          .slice(0, 3 - visible.length)
      : []
  const current = all.find((x) => keyOf(x) === selection) ?? (term ? undefined : visible[0])
  const room = current ? all.filter((x) => x.room === current.room).sort((a, b) => a.at - b.at) : []
  const account = (x: Entry) => accounts?.find((a) => a.id === x.account)
  const title = current && (current.preference.topic || current.subject)
  const state = current && reason(current, current.preference, now)

  const show = (x?: Entry) => {
    rename(false)
    setSelection(x ? keyOf(x) : '')
  }
  /** Applies one change to every open message of a room, moves on, and offers the way back. */
  async function settle(head: Entry, change: Partial<Preference>, text: string, move = true) {
    if (settling.current) return
    settling.current = true
    const group = all.filter((x) => x.room === head.room)
    const before = group.map((x) => ({ ...refOf(x), preference: x.preference }))
    const at = visible.findIndex((x) => x.room === head.room)
    const next = visible[at + 1] ?? visible[at - 1]
    if (move) {
      leave(head.room)
      await new Promise((r) => setTimeout(r, 260))
    }
    let done: Data | undefined
    for (const x of group) {
      done = await run('inbox', {
        command: { action: 'edit', ...refOf(x), preference: { ...x.preference, read: true, ...change } }
      })
      if (!done) break
    }
    leave('')
    settling.current = false
    if (done) setData(done)
    else return void apply({ action: 'list' })
    if (move && current?.room === head.room) show(next)
    toast(tr(text), {
      kind: 'done',
      action: {
        label: tr('rewindUndo'),
        run: async () => {
          for (const x of before) await apply({ action: 'edit', ...x })
          show(head)
        }
      }
    })
  }
  const finish = (x: Entry) => settle(x, { stage: 'done', snooze: 0, manual: true }, 'markedDone')
  const snooze = (x: Entry, at: number) => settle(x, { snooze: at }, 'putOff')
  const reopen = (x: Entry) =>
    settle(x, { stage: 'readonly', manual: false, snooze: 0 }, 'broughtBack', tab !== 'all')
  const edit = (x: Entry, part: Partial<Preference>) =>
    apply({ action: 'edit', ...refOf(x), preference: { ...x.preference, ...part } })
  const letterText = (x: Entry) =>
    [senderName(x.sender) + ' · ' + x.subject, ...x.body.trim().split('\n')]
      .map((line) => ('> ' + line).trim())
      .join('\n')
  async function work(x: Entry) {
    const fresh = !x.workSession
    const result = await apply({ action: 'resume', ...refOf(x), sid })
    if (!result?.sid) return
    if (fresh) annotate(letterText(x), result.sid)
    else close()
    const token = result.undo
    if (token)
      toast(tr(fresh ? 'workStarted' : 'workResumed'), {
        kind: 'done',
        action: {
          label: tr('rewindUndo'),
          run: () => void run('inbox', { command: { action: 'undoResume', token } })
        }
      })
  }
  const step = (by: number) => {
    const at = visible.findIndex((x) => x.room === current?.room)
    const next = visible[Math.max(0, Math.min(visible.length - 1, at + by))]
    if (!next) return
    show(next)
    document.querySelector(`[data-room="${CSS.escape(next.room)}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || typing(e.target)) return
    if (document.querySelector('dialog[open], .menu:popover-open') || !document.querySelector('.mailroom'))
      return
    const act = {
      j: () => step(1),
      k: () => step(-1),
      ArrowDown: () => step(1),
      ArrowUp: () => step(-1),
      e: () => current && !leaving && stageOf(current) !== 'done' && void finish(current),
      h: () => {
        const button = document.querySelector('[data-id="snooze"]')
        if (current && button) snoozeMenu(button, (at) => void snooze(current, at))
      },
      r: () => document.querySelector<HTMLElement>('[data-id="replyText"]')?.focus(),
      '/': () => document.querySelector<HTMLElement>('#contactList [type="search"]')?.focus()
    }[e.key]
    if (!act) return
    e.preventDefault()
    act()
  }
  useEffect(() => {
    const press = (e: KeyboardEvent) => keys.current(e)
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [])
  const unread = current && current.unread && !current.preference.read ? keyOf(current) : ''
  useEffect(() => {
    if (!unread || !current) return
    // Passing by with the arrow keys is not reading.
    // While the room is being settled, the state seen here is already out of date.
    // A topic may have been split or named in the meantime, which must not be undone here.
    const timer = setTimeout(async () => {
      await applying.current
      const now = fresh.current?.items.find((x) => keyOf(x) === unread)
      if (now && !now.preference.read && !settling.current) void edit(now, { read: true })
    }, 1200)
    return () => clearTimeout(timer)
  }, [unread])
  useEffect(() => {
    // What was open last time may be finished by now.
    if (data && !visible.some((x) => x.room === current?.room)) show()
  }, [!data])
  const shown = current ? keyOf(current) : ''
  useEffect(() => {
    // The first letter opens by itself. From then on a new order must not swap it for another one,
    // least of all while a menu or a dialog is about to act on it.
    if (shown && !selection) setSelection(shown)
  }, [shown, selection])
  useEffect(() => {
    const target = document.getElementById('selectedLetter')
    if (room.length > 1) target?.scrollIntoView({ block: 'nearest' })
    else thread.current?.scrollTo(0, 0)
  }, [shown])

  const failing = [
    ...new Set([
      ...sync.failed.filter((x) => x.config.service !== 'mcp').map((x) => x.config.name),
      ...(feeds ?? []).filter((x) => x.trouble).map((x) => x.name)
    ])
  ]
  const portal = document.getElementById('contactList')
  const count = (at: Tab) => heads.filter((x) => inTab(x, at)).length
  const quiet = data?.quiet
  const replies = !!data?.paused || !!accounts?.some((x) => x.config.allowWrite)
  const more = (e: React.MouseEvent) =>
    openMenu(e, [
      {
        label: tr('pollInbox'),
        id: 'poll',
        icon: <RefreshCw />,
        checked: sync.poll || undefined,
        run: () => sync.setPoll(!sync.poll)
      },
      replies && {
        label: tr('pauseReplies'),
        id: 'pauseReplies',
        icon: <PauseCircle />,
        checked: data?.paused || undefined,
        run: () => void apply({ action: 'pauseReplies', paused: !data?.paused })
      },
      {
        label: tr('quietTimes'),
        id: 'quiet',
        icon: <Moon />,
        hint: quiet && quiet.start + '–' + quiet.end,
        run: () => openWindow('quiet')
      },
      '-',
      { label: tr('askToLink'), id: 'askToLink', icon: <Sparkles />, run: () => openWindow('link') },
      { label: tr('connectors'), id: 'connectors', icon: <Unplug />, run: () => setup('connectors') }
    ])
  const tabs: Tab[] = ['later', 'all', ...stages]
  const special = tabs.includes(tab)
  const list = (
    <>
      <div className="mailSearch">
        <Search />
        <input
          type="search"
          aria-label={tr('search')}
          placeholder={tr('findContact')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.stopPropagation()
              setQuery('')
            }
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !term) return
            const only = visible[0]
            if (!only) return
            show(only)
            if (visible.length + chats.length === 1 && continuation && exactSender(only.sender, term))
              void work(only)
          }}
        />
        <button
          className="iconButton"
          data-id="syncInbox"
          title={tr('readNow')}
          disabled={sync.busy || !accounts?.length}
          data-busy={sync.busy}
          onClick={sync.refresh}
        >
          <RefreshCw />
        </button>
        <button
          className="iconButton"
          data-id="inboxMenu"
          title={tr('more')}
          aria-haspopup="menu"
          onClick={more}
        >
          <Ellipsis />
        </button>
      </div>
      {!query && (
        <div className="mailTabs">
          <div className="segments" role="group" aria-label={tr('status')}>
            {(['needed', 'unneeded'] as const).map((id) => (
              <button
                key={id}
                data-filter={id}
                aria-pressed={tab === id}
                onClick={() => {
                  setTab(id)
                  show()
                }}
              >
                {tr(id)} {data && <b>{count(id)}</b>}
              </button>
            ))}
          </div>
          <button
            className={special ? 'iconButton on' : 'iconButton'}
            data-id="inboxFilter"
            title={tr('status')}
            aria-haspopup="menu"
            onClick={(e) =>
              openMenu(
                e,
                tabs.map((id) => ({
                  label: id === 'later' ? tr('putAside') : stageLabel(id),
                  id: 'filter-' + id,
                  hint: data && String(count(id)),
                  checked: tab === id || undefined,
                  run: () => {
                    setTab(tab === id ? 'needed' : id)
                    show()
                  }
                }))
              )
            }
          >
            <ListFilter />
          </button>
        </div>
      )}
      {special && !query && (
        <button
          className="mailFilter"
          onClick={() => {
            setTab('needed')
            show()
          }}
        >
          <span className="clip grow">{tab === 'later' ? tr('putAside') : stageLabel(tab)}</span>
          <X />
        </button>
      )}
      <div className="mailList" role="group" aria-label={tr('inbox')}>
        {visible.map((x) => (
          <QueueRow
            key={x.room}
            entry={x}
            account={account(x)}
            active={current?.room === x.room}
            leaving={leaving === x.room}
            now={now}
            count={all.filter((y) => y.room === x.room).length}
            linked={x.workSession ? titles.get(x.workSession) : undefined}
            choose={() => show(x)}
            finish={() => void finish(x)}
            reopen={() => void reopen(x)}
            snooze={(at) => void snooze(x, at)}
          />
        ))}
        {chats.map((t) => (
          <button
            key={t.id}
            className="mailChat"
            data-id="threadMatch"
            onClick={async () => {
              await run('select', { sid: t.id })
              close()
            }}
          >
            <MessageSquare />
            <span className="clip grow">{t.title}</span>
            <small>{tr('conversation')}</small>
          </button>
        ))}
        {data && !visible.length && !chats.length && (
          <p className="mailNone">{tr(term ? 'noHits' : tab === 'needed' ? 'nothingToDo' : 'nothingHere')}</p>
        )}
      </div>
      {data?.paused && (
        <div className="mailAlert">
          <PauseCircle />
          <span className="grow">{tr('repliesPaused')}</span>
          <button onClick={() => apply({ action: 'pauseReplies', paused: false })}>{tr('resumeIt')}</button>
        </div>
      )}
      {failing.length > 0 && (
        <div className="mailAlert" role="alert" data-kind="bad">
          <CircleAlert />
          <span className="clip grow">
            {tr('cannotRead')} · {failing.join(', ')}
          </span>
          <button onClick={() => setup('connectors')}>{tr('checkIt')}</button>
        </div>
      )}
    </>
  )
  const actions = (e: React.MouseEvent) =>
    current &&
    openMenu(e, [
      { label: tr('note'), id: 'quoteContact', icon: <Quote />, run: () => annotate(letterText(current)) },
      { label: tr('rename'), id: 'renameTopic', icon: <Pencil />, run: () => rename(true) },
      room.length > 1 && {
        label: tr('splitTopic'),
        id: 'splitTopic',
        icon: <Split />,
        run: () => {
          const parts = [
            current.sender.slice(0, 60),
            account(current)?.config.name.slice(0, 36),
            current.subject
          ]
          void edit(current, { topic: parts.filter(Boolean).join(' · ').slice(0, 180) })
        }
      },
      { label: tr('joinTopic'), id: 'joinTopic', icon: <Link2 />, run: () => openWindow('join') },
      {
        label: tr('replyRule'),
        id: 'replyRule',
        icon: <SlidersHorizontal />,
        run: () => openWindow('rule')
      },
      snapshot.org?.rights.includes('use') && {
        label: tr('giveTeam'),
        id: 'giveTeam',
        icon: <Share2 />,
        run: () => openWindow('share')
      }
    ])
  const joinable = current
    ? heads.filter(
        (x) =>
          x.room !== current.room &&
          (account(x)?.organization || '') === (account(current)?.organization || '')
      )
    : []
  return (
    <div className="mailroom">
      {portal && createPortal(list, portal)}
      <header className="chatHeader">
        {collapsed && (
          <button
            className="iconButton"
            data-keys={keyLabel(sidebarKey)}
            title={tr('showSidebar')}
            onClick={showSidebar}
          >
            <PanelLeftOpen />
          </button>
        )}
        <div className="chatTitle">
          {current && renaming ? (
            <input
              autoFocus
              aria-label={tr('topic')}
              maxLength={180}
              defaultValue={title}
              onFocus={(e) => e.target.select()}
              onBlur={(e) => {
                const next = e.target.value.trim()
                rename(false)
                if (next && next !== title) void edit(current, { topic: next })
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Escape') e.currentTarget.value = title ?? ''
                if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
              }}
            />
          ) : (
            current && (
              <button data-id="chatTitle" title={tr('rename')} onClick={() => rename(true)}>
                <strong className="clip">{title}</strong>
                <Pencil />
              </button>
            )
          )}
          {current && state && (
            <button
              className="stageChip"
              data-stage={state.stage}
              data-id="stage"
              title={tr(state.basis)}
              aria-haspopup="menu"
              onClick={(e) =>
                openMenu(
                  e,
                  stages.map((stage) => ({
                    label: stageLabel(stage),
                    id: 'stage-' + stage,
                    checked: state.stage === stage || undefined,
                    run: () => void edit(current, { stage, manual: true })
                  }))
                )
              }
            >
              {stageLabel(state.stage)}
            </button>
          )}
        </div>
        {current && (
          <div className="chatTools">
            <span className="mailDue" data-set={!!current.preference.deadline} title={tr('replyBy')}>
              <DayInput
                label={tr('replyBy')}
                value={
                  current.preference.deadline
                    ? new Date(current.preference.deadline).toLocaleDateString('sv-SE')
                    : ''
                }
                change={(day) =>
                  void edit(current, { deadline: day ? new Date(day + 'T18:00').getTime() : 0 })
                }
              />
            </span>
            <button className="quietButton" data-id="startWork" onClick={() => void work(current)}>
              <MessageSquare />
              <span>{tr(current.workSession ? 'backToWork' : 'workInChat')}</span>
            </button>
            {stageOf(current) === 'done' || later(current) ? (
              <button data-id="reopen" onClick={() => void reopen(current)}>
                <RotateCcw />
                {tr('putBack')}
              </button>
            ) : (
              <>
                <button
                  className="iconButton"
                  data-id="snooze"
                  data-keys="H"
                  title={tr('later')}
                  aria-haspopup="menu"
                  onClick={(e) => snoozeMenu(e, (at) => void snooze(current, at))}
                >
                  <AlarmClock />
                </button>
                <button
                  data-id="finish"
                  data-keys="E"
                  title={tr('markDone')}
                  onClick={() => void finish(current)}
                >
                  <Check />
                  {tr('done')}
                </button>
              </>
            )}
            <button
              className="iconButton"
              data-id="contactMenu"
              title={tr('more')}
              aria-haspopup="menu"
              onClick={actions}
            >
              <Ellipsis />
            </button>
          </div>
        )}
      </header>
      {!data ? (
        placeholder
      ) : current ? (
        <>
          <div className="mailThread" ref={thread} key={current.room}>
            <div className="mailColumn">
              {later(current) && (
                <p className="mailHint">
                  <AlarmClock />
                  {tr('comesBack').replace('{time}', fmt(current.preference.snooze))}
                </p>
              )}
              {room.map((x) => (
                <MailLetter
                  key={keyOf(x)}
                  entry={x}
                  now={now}
                  current={x === current}
                  heading={topic(x.subject) !== topic(title ?? '')}
                  source={account(x)?.config.name}
                  answer={() => show(x)}
                  open={(url) => void run('link', { url })}
                />
              ))}
            </div>
          </div>
          <Reply
            key={shown}
            item={current}
            account={account(current)}
            {...{ sid, snapshot, apply, setup }}
            open={(url) => void run('link', { url })}
            consult={() => void work(current)}
            copy={(text) => {
              void run('copy', { code: text })
              toast(tr('copied'), { kind: 'done' })
            }}
            sent={() => {
              const at = visible.findIndex((x) => x.room === current.room)
              show(visible[at + 1] ?? visible[at - 1])
              toast(tr('replySent').replace('{name}', senderName(current.sender)), { kind: 'done' })
            }}
          />
        </>
      ) : (
        <div className="mailEmpty">
          <span className="mailCalm" data-first={accounts?.length === 0}>
            {accounts?.length === 0 ? <Inbox /> : <Check />}
          </span>
          <h2>{tr(accounts?.length === 0 ? 'inboxFirst' : term ? 'noHits' : 'allClear')}</h2>
          <p>{tr(accounts?.length === 0 ? 'inboxFirstHelp' : term ? 'chooseContact' : 'allClearHelp')}</p>
          {accounts?.length === 0 ? (
            <>
              <div className="row">
                {(['slack', 'gmail', 'office', 'github', 'mail'] as const).map((x) => (
                  <ProviderMark key={x} name={x} />
                ))}
              </div>
              <div className="row">
                <button className="primary" data-id="askToLink" onClick={() => openWindow('link')}>
                  <Sparkles />
                  {tr('askToLink')}
                </button>
                <button data-id="linkFirst" onClick={() => setup('connectors')}>
                  {tr('addService')}
                </button>
              </div>
            </>
          ) : (
            <button disabled={sync.busy} onClick={sync.refresh}>
              <RefreshCw />
              {tr(sync.busy ? 'loading' : 'readNow')}
            </button>
          )}
        </div>
      )}
      {window_ === 'link' && (
        <TalkDialog
          {...{ run, snapshot }}
          providers={() => setup('providers')}
          official={(service) => {
            sessionStorage.setItem('openService', service)
            setup('connectors')
          }}
          openInbox={() => openWindow(undefined)}
          close={() => openWindow(undefined)}
        />
      )}
      {current && window_ === 'rule' && (
        <RuleDialog
          item={current}
          account={account(current)}
          {...{ apply }}
          close={() => openWindow(undefined)}
        />
      )}
      {current && window_ === 'share' && snapshot.org && (
        <GiveTeam
          org={snapshot.org}
          run={run}
          body={[current.subject, current.body].join('\n').slice(0, 8000)}
          due={current.preference.deadline}
          close={() => openWindow(undefined)}
        />
      )}
      {current && window_ === 'join' && (
        <Modal title={tr('joinTopic')} close={() => openWindow(undefined)} id="joinDialog">
          <div className="pickList">
            {joinable.map((x) => (
              <button
                key={x.room}
                onClick={() => {
                  openWindow(undefined)
                  void edit(current, { topic: (x.preference.topic || x.subject).trim().slice(0, 180) })
                }}
              >
                <ProviderMark name={account(x)?.config.service || 'mail'} />
                <span className="clip grow">{x.preference.topic || x.subject}</span>
                <small className="clip">{senderName(x.sender)}</small>
              </button>
            ))}
            {!joinable.length && <p>{tr('nothingHere')}</p>}
          </div>
        </Modal>
      )}
      {quiet && window_ === 'quiet' && (
        <Modal title={tr('quietTimes')} close={() => openWindow(undefined)} id="quietDialog">
          <div className="dialogForm">
            <p>{tr('quietHelp')}</p>
            <div className="formPair">
              {(['start', 'end'] as const).map((field) => (
                <label className="field" key={field}>
                  {tr(field === 'start' ? 'quietFrom' : 'quietTo')}
                  <select
                    value={quiet[field]}
                    onChange={(e) => apply({ action: 'quiet', ...quiet, [field]: Number(e.target.value) })}
                  >
                    {Array.from({ length: 24 }, (_, hour) => (
                      <option key={hour} value={hour}>
                        {String(hour).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {quiet.start === quiet.end && <p className="footnote">{tr('quietOff')}</p>}
          </div>
        </Modal>
      )}
    </div>
  )
}
function GiveTeam({
  org,
  run,
  body,
  due,
  close
}: {
  org: NonNullable<Snapshot['org']>
  run: Run
  body: string
  due: number
  close: () => void
}) {
  const directory = useDirectory(run, true)
  return (
    <ShareNote
      {...{ org, run, close, body, due }}
      kind="inbox"
      people={(directory.data?.people ?? []).filter((x) => !x.revoked)}
      units={directory.data?.departments ?? []}
      send={async (command, text) => {
        const reply = await run('operations', { command })
        if (reply && text) toast(tr(text), { kind: 'done' })
        return reply
      }}
    />
  )
}
