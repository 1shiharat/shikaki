import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  AtSign,
  CornerUpRight,
  CalendarClock,
  Download,
  File,
  FileDiff,
  Flag,
  ListChecks,
  FolderTree,
  GitFork,
  GitBranch,
  ListPlus,
  NotebookPen,
  Mic,
  Paperclip,
  Scan,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Square,
  SquarePen,
  Sparkles,
  SquareTerminal,
  Target,
  Users,
  UsersRound,
  X,
  Zap,
  Unplug
} from 'lucide-react'
import type { Room } from '../../shared/bots'
import type { Run, Snapshot, Thread } from '../../shared/model'
import { hasScreen } from '../../core/agents/ownScreen'
import { withRemarks } from '../../core/text/remarks'
import { Counted } from '../git/counted'
import { locale, tr } from '../i18n'
import { TalkControls, TalkGlow, TalkNotice, TalkStart, talkHint } from '../voice/controls'
import type { TalkState } from '../voice/useTalk'
import { BotFace } from '../bots/face'
import { RoomModeButton } from '../bots/room'
import { ChatSchedule } from '../sessions/chatSchedule'
import { RoomRing } from '../sessions/room'
import { ModelBar } from '../sessions/modelBar'
import { carries, filesOf } from '../shell/dragOut'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'
import { keyLabel } from '../shell/tooltip'
import { asPrompt, kinds } from '../playbooks/content'
import { useNextWords } from './nextWords'
import { RemarkList } from './remarkList'
import { changeRemarks, useRemarks } from './remarks'
import { ReviewDialog } from './review'
import type { Release } from '../../core/playbooks/library'
import type { Checkout } from '../../shared/worktree'
import { AccessChip } from '../sessions/access'
import { folderName } from '../sidebar/rows'

const { call } = window.shikaki
export type FileRef = { id: string; name: string; src?: string }
export const attachmentLimit = 5
/** The systems whose own tool for cutting out a part of the screen is used. */
export const canGrab = /^(?:Mac|Win)/.test(navigator.platform)
/** The most a goal may use, in tokens. */
const budgets = [0, 200000, 500000, 1000000, 3000000]
const commands = {
  new: SquarePen,
  search: Search,
  export: Download,
  fork: GitFork,
  git: FileDiff,
  files: FolderTree,
  terminal: SquareTerminal,
  schedule: CalendarClock,
  settings: Settings
}
const reasons = {
  halted: 'gateHalted',
  login: 'gateLogin',
  role: 'gateRole',
  usage: 'gateUsage',
  package: 'gatePackage',
  provider: 'gateProvider',
  model: 'gateModel',
  cli: 'gateCli',
  write: 'gateWrite',
  full: 'gateFull',
  plugin: 'gatePlugin',
  account: 'gateAccount',
  rule: 'policyError'
}
/** Fixed words from the rules. Anything else in a detail is a name and is shown as it is. */
const details: Record<string, string> = { network: 'gateNetwork', trust: 'untrusted', personal: 'personal' }
const partKey = (x: Release) => 'part:' + x.digest
const botKey = (id: number) => 'bot:' + id
const everyone = 'bot:all'
const agentKey = (name: string) => 'agent:' + name
type Props = {
  snapshot: Snapshot
  thread: Thread
  /** Bots answer here, each with its own AI. */
  room?: Room
  checkout?: Checkout
  run: Run
  body: string
  write: (text: string | ((old: string) => string)) => void
  files: FileRef[]
  setFiles: (change: (old: FileRef[]) => FileRef[]) => void
  /** With a bot it goes there, and the agent of the conversation stays out of it. */
  send: (interrupt?: boolean, bot?: number) => Promise<boolean>
  execute: (key: string) => void
  keys: Record<string, string>
  manageAccounts: (provider: string) => void
  recording: boolean
  /** The spoken conversation, if there is one. */
  talk: TalkState
  sending: boolean
  /** Proposes what to say next, when the person wants that. */
  foresee: boolean
  /** Goes to a message of the conversation. */
  jump: (message: number) => void
  openFile: (file: string, line?: number) => void
  /** Opens a terminal in which Claude Code leads a team. */
  team: (words: string) => void
}
export function Composer(props: Props) {
  const { snapshot, thread, room, run, body, write, files, setFiles, send, execute, recording, talk } = props
  const talking = talk.phase !== 'idle'
  const sid = thread.id
  const input = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [hits, setHits] = useState<string[]>([])
  const [index, setIndex] = useState(0)
  const [dismissed, dismiss] = useState('')
  const [dropping, setDropping] = useState(false)
  // The next thing sent is what the agent works toward, round after round.
  const [aiming, aim] = useState(false)
  const [budget, setBudget] = useState(0)
  const [chosen, hand] = useState<number>()
  const bots = snapshot.bots.filter((x) => (room ? room.bots.includes(x.id) : x.id !== thread.bot))
  const target = room ? undefined : bots.find((x) => x.id === chosen)
  const [reviewing, review] = useState(false)
  const [starting, start] = useState(false)
  const busy = room ? room.busy.length > 0 : snapshot.running.includes(sid)
  const gate = snapshot.gate
  const blocked = !room && !!gate && !gate.allowed
  const last = snapshot.messages.at(-1)?.id
  // A name may follow the words directly, as is usual where nobody writes spaces.
  const token = body.match(room ? /(?<![\p{Script=Latin}\p{N}._-])@([^\s@]*)$/u : /(?:^|\s)@([^\s@]*)$/)?.[1]
  const slash = /^\/[^\s/]*$/u.test(body)
  // Skills and playbooks in use are one keystroke away, next to the commands of the app.
  const [parts, setParts] = useState<Release[]>([])
  useEffect(() => {
    if (!slash || room) return
    let live = true
    void call('library', { sid, command: { action: 'list' } })
      .then(({ entries, active }) => {
        if (live)
          setParts(
            entries.filter((x) => active.includes(x.digest) && (x.kind === 'skill' || x.kind === 'playbook'))
          )
      })
      .catch(() => {
        if (live) setParts([])
      })
    return () => {
      live = false
    }
  }, [sid, slash])
  useEffect(() => {
    let live = true
    setIndex(0)
    if (token === undefined) return setHits([])
    const timer = setTimeout(
      () =>
        void call('lookup', { sid, q: token })
          .then((rows) => {
            if (live) setHits(rows.slice(0, 30).map((x) => x.file))
          })
          .catch(() => {
            if (live) setHits([])
          }),
      90
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [sid, token])
  useEffect(() => {
    input.current?.focus()
  }, [sid])
  // Claude Code takes its commands away together with its tools.
  const pursues = thread.provider === 'codex' || (thread.provider === 'claude' && snapshot.access !== 'read')
  const pursue = !room && ['claude', 'codex'].includes(thread.provider)
  // These two ask for more in the app, and are there before the agent has told what it knows.
  const asked: Snapshot['commands'] =
    !pursues || room
      ? []
      : [
          { name: 'goal', description: tr('goalSetHelp'), hint: '' },
          {
            name: thread.provider === 'codex' ? 'review' : 'code-review',
            description: tr('reviewSetHelp'),
            hint: ''
          }
        ]
  // Skills and commands of the agent only answer while it may do more than read.
  const offered = [
    ...asked,
    ...(snapshot.access === 'read' || room ? [] : snapshot.commands).filter(
      (x) => !asked.some((y) => y.name === x.name)
    )
  ]
  const remarks = useRemarks(sid)
  const next = useNextWords(sid, {
    on: props.foresee && !room && !snapshot.question,
    busy,
    empty: !body && !remarks.length && !files.length && !aiming && !target && !talking
  })
  const planning = snapshot.chosen.mode === 'plan'
  const called = token?.toLocaleLowerCase() ?? ''
  const found =
    token === undefined || target
      ? []
      : bots
          .filter((x) => x.name.toLocaleLowerCase().includes(called))
          .sort(
            (a, b) =>
              +a.paused - +b.paused ||
              +b.name.toLocaleLowerCase().startsWith(called) - +a.name.toLocaleLowerCase().startsWith(called)
          )
          .slice(0, room ? 8 : 5)
  const all = tr('roomEveryone')
  const withAll = room && token !== undefined && all.toLocaleLowerCase().startsWith(called)
  const typed = body.slice(1).toLocaleLowerCase()
  const items =
    dismissed === body
      ? []
      : slash
        ? [
            ...parts
              .filter((x) => (x.name + ' ' + x.description).toLocaleLowerCase().includes(typed))
              .map(partKey),
            ...offered
              .filter((x) => (x.name + ' ' + x.description).toLocaleLowerCase().includes(typed))
              .sort((a, b) => +b.name.startsWith(typed) - +a.name.startsWith(typed))
              .slice(0, 40)
              .map((x) => agentKey(x.name)),
            ...Object.keys(commands).filter(
              (x) =>
                (x.startsWith(typed) || tr(x).toLocaleLowerCase().includes(typed)) &&
                (x !== 'fork' || (last && !room)) &&
                (x !== 'schedule' || !room)
            )
          ]
        : token === undefined
          ? []
          : [...found.map((x) => botKey(x.id)), ...(withAll ? [everyone] : []), ...hits]
  const add = (next: FileRef[]) =>
    setFiles((old) => {
      const all = [...old, ...next.filter((x) => !old.some((y) => y.id === x.id))]
      if (all.length > attachmentLimit) toast(tr('attachLimit'))
      return all.slice(0, attachmentLimit)
    })
  async function pick(item: string) {
    const part = parts.find((x) => partKey(x) === item)
    const bot = slash ? undefined : bots.find((x) => botKey(x.id) === item)
    const name = item === everyone ? all : room && bot ? bot.name : ''
    if (bot?.paused) return
    if (name) {
      write((old) => old.slice(0, old.lastIndexOf('@')) + '@' + name + ' ')
    } else if (bot) {
      write((old) => old.slice(0, old.lastIndexOf('@')))
      aim(false)
      hand(bot.id)
    } else if (part) {
      const done = await run('library', { sid, command: { action: 'use', hash: part.digest, input: '' } })
      if (done) write(asPrompt(part) + '\n')
    } else if (item === agentKey('goal')) {
      write('')
      aim(true)
    } else if (pursues && item === agentKey(thread.provider === 'codex' ? 'review' : 'code-review')) {
      write('')
      return review(true)
    } else if (item.startsWith('agent:')) {
      write('/' + item.slice(6) + ' ')
    } else if (slash) {
      write('')
      if (item === 'fork') {
        if (last) await run('fork', { sid, until: last })
      } else execute(item)
    } else {
      const file = await run('reference', { sid, file: item })
      if (file) {
        add([file])
        write((old) => old.slice(0, old.lastIndexOf('@')) + '@' + item + ' ')
      }
    }
    input.current?.focus()
  }
  function images(data: DataTransfer) {
    const found = [...data.files].filter((x) => x.type.startsWith('image/'))
    for (const image of found.slice(0, attachmentLimit)) {
      const reader = new FileReader()
      reader.onload = async () => {
        const file = await run('paste', { sid, data: String(reader.result) })
        if (file) add([file])
      }
      reader.readAsDataURL(image)
    }
    return found.length > 0
  }
  async function grab() {
    const { picture, trouble } = (await run('grabScreen')) ?? {}
    if (trouble)
      return toast(tr(trouble === 'denied' ? 'grabDenied' : 'grabMissing'), {
        kind: 'error',
        ...(trouble === 'denied' && {
          action: { label: tr('grabAllow'), run: () => void run('allowGrab') }
        })
      })
    if (!picture) return
    const file = await run('paste', { sid, data: picture })
    if (file) add([file])
    input.current?.focus()
  }
  const wants = !!body.trim() || remarks.length > 0
  const canSend = wants && (!blocked || !!target) && !props.sending && !starting
  async function submit(interrupt = false) {
    if (target) {
      if (await send(false, target.id)) hand(undefined)
      return
    }
    if (!aiming) return void (await send(interrupt))
    start(true)
    const begun = await run('goal', {
      sid,
      act: 'set',
      text: withRemarks(remarks, body),
      budget: budget || undefined
    })
    start(false)
    if (!begun) return
    changeRemarks(sid, (old) => old.filter((x) => !remarks.includes(x)))
    write('')
    aim(false)
    setBudget(0)
  }
  return (
    <div
      className="composer"
      data-dropping={dropping}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files') && !carries(e.dataTransfer, sid)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={async (e) => {
        setDropping(false)
        const paths = filesOf(e.dataTransfer, sid)
        if (!paths.length && !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        if (paths.length) {
          for (const path of paths.slice(0, attachmentLimit)) {
            const file = await run('reference', { sid, file: path })
            if (!file) break
            add([file])
            write((old) => old + (old && !/\s$/.test(old) ? ' ' : '') + '@' + path + ' ')
          }
        } else if (!images(e.dataTransfer)) toast(tr('dropImages'))
        input.current?.focus()
      }}
    >
      {items.length > 0 && (
        <div className="suggestions" role="listbox" ref={list} aria-label={tr(slash ? 'command' : 'files')}>
          {items.map((x, i) => {
            const bot = !slash && found.find((y) => botKey(y.id) === x)
            const part = slash ? parts.find((y) => partKey(y) === x) : undefined
            const command = slash ? offered.find((y) => agentKey(y.name) === x) : undefined
            const Icon = command
              ? Sparkles
              : x === everyone
                ? UsersRound
                : part
                  ? kinds[part.kind]
                  : slash
                    ? commands[x as keyof typeof commands]
                    : File
            const at = x.lastIndexOf('/') + 1
            return (
              <button
                key={x}
                role="option"
                aria-selected={i === index}
                aria-disabled={!!bot && bot.paused}
                className={i === index ? 'on' : ''}
                onPointerMove={() => setIndex(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(x)}
              >
                {bot ? <BotFace bot={bot} size={20} /> : <Icon />}
                {bot ? (
                  <>
                    <b className="clip">{bot.name}</b>
                    <small className="clip">{bot.paused ? tr('botPaused') : bot.line || tr('bots')}</small>
                  </>
                ) : x === everyone ? (
                  <>
                    <b className="clip">{all}</b>
                    <small className="clip">{tr('roomAllHelp')}</small>
                  </>
                ) : part ? (
                  <>
                    <b className="clip">{part.name}</b>
                    <small className="clip">{part.description || tr(part.kind)}</small>
                  </>
                ) : command ? (
                  <>
                    <b>/{command.name}</b>
                    <small className="clip">{command.description || command.hint}</small>
                  </>
                ) : slash ? (
                  <>
                    <b>/{x}</b>
                    <small>{tr(x)}</small>
                  </>
                ) : (
                  <>
                    <b className="clip">{x.slice(at)}</b>
                    <small className="clip">{x.slice(0, at)}</small>
                  </>
                )}
              </button>
            )
          })}
        </div>
      )}
      {blocked && (
        <div className="gateBar" role="alert" data-id="gate">
          <ShieldAlert />
          <span>
            {gate.reasons
              .map(
                (x) =>
                  tr(reasons[x.code]) +
                  (x.detail
                    ? ' · ' + (Object.hasOwn(details, x.detail) ? tr(details[x.detail]) : x.detail)
                    : '')
              )
              .join('\n')}
          </span>
          {gate.reasons.some((x) => x.code === 'login') && (
            <button data-id="gateLogin" onClick={() => execute('signIn')}>
              {tr('org')}
            </button>
          )}
          {gate.reasons.some((x) => ['provider', 'model', 'account', 'cli'].includes(x.code)) && (
            <button
              data-id="gatePick"
              onClick={() => document.querySelector<HTMLButtonElement>('[data-id=modelPicker]')?.click()}
            >
              {tr('chooseOther')}
            </button>
          )}
          {gate.reasons.some((x) => x.code === 'full') && !gate.reasons.some((x) => x.code === 'write') && (
            <button data-id="gateAsk" onClick={() => void run('access', { sid, access: 'edit' })}>
              {tr('accessEdit')}
            </button>
          )}
          {gate.reasons.some((x) => ['write', 'package'].includes(x.code)) && (
            <button
              onClick={() =>
                gate.reasons.some((x) => x.code === 'package')
                  ? execute('library')
                  : void run('access', { sid, access: 'read' })
              }
            >
              {tr(gate.reasons.some((x) => x.code === 'package') ? 'library' : 'accessRead')}
            </button>
          )}
        </div>
      )}
      {reviewing && (
        <ReviewDialog
          provider={thread.provider}
          project={thread.project}
          close={() => review(false)}
          {...{ sid, run }}
        />
      )}
      {talking ? <TalkGlow talk={talk} /> : null}
      <TalkNotice talk={talk} />
      <Tray {...{ snapshot, thread, room, run, busy, execute }} checkout={props.checkout} handed={!!target} />
      <div
        className="composerBox"
        data-recording={recording}
        data-aiming={aiming}
        data-talking={talking ? (talk.draft ? 'draft' : 'on') : undefined}
      >
        {aiming && (
          <div className="aimBar">
            <Target />
            <b>{tr('goal')}</b>
            <small className="clip">{tr('goalHelp')}</small>
            {thread.provider === 'codex' && (
              <label title={tr('goalBudgetHelp')}>
                {tr('goalBudget')}
                <select
                  data-id="goalBudget"
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                >
                  {budgets.map((n) => (
                    <option key={n} value={n}>
                      {n ? Intl.NumberFormat(locale, { notation: 'compact' }).format(n) : tr('goalNoBudget')}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="iconButton" data-id="aimEnd" title={tr('close')} onClick={() => aim(false)}>
              <X />
            </button>
          </div>
        )}
        {target && (
          <div className="aimBar" data-id="handTo">
            <BotFace bot={target} size={20} />
            <b className="clip">{tr('giveTo').replace('{name}', target.name)}</b>
            <small className="clip">{tr('handToHelp')}</small>
            <button
              className="iconButton"
              data-id="handEnd"
              title={tr('close')}
              onClick={() => hand(undefined)}
            >
              <X />
            </button>
          </div>
        )}
        {files.length > 0 && (
          <div className="attachments">
            {files.map((f) => (
              <span className="attachment" key={f.id} title={f.name}>
                {f.src ? <img alt="" src={f.src} /> : <Paperclip />}
                <span className="clip">{f.name}</span>
                <button
                  className="iconButton"
                  title={tr('detach')}
                  onClick={() => setFiles((old) => old.filter((x) => x.id !== f.id))}
                >
                  <X />
                </button>
              </span>
            ))}
          </div>
        )}
        <RemarkList
          {...{ sid, jump: props.jump, openFile: props.openFile }}
          done={() => input.current?.focus()}
        />
        {next.words && (
          <button
            className="takeNext"
            data-id="takeNext"
            title={tr('nextWordsTake').replace('{key}', 'Tab')}
            aria-label={tr('nextWordsTake').replace('{key}', 'Tab') + ': ' + next.words}
            onClick={() => {
              write(next.take())
              input.current?.focus()
            }}
          >
            Tab
          </button>
        )}
        <textarea
          ref={input}
          rows={1}
          data-next={!!next.words}
          aria-label={tr('ask')}
          placeholder={
            talking
              ? talkHint(talk)
              : next.words ||
                tr(
                  room
                    ? 'roomHint'
                    : target
                      ? 'handHint'
                      : aiming
                        ? 'goalAim'
                        : !busy
                          ? 'askHint'
                          : snapshot.steers
                            ? 'askSteer'
                            : 'askNext'
                )
                  .replace('{keys}', keyLabel('⏎'))
                  .replace('{name}', target?.name ?? '')
          }
          value={body}
          onPaste={(e) => {
            if (images(e.clipboardData)) e.preventDefault()
          }}
          onChange={(e) => {
            write(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (
              items.length &&
              !e.shiftKey &&
              ['ArrowUp', 'ArrowDown', 'Tab', 'Enter', 'Escape'].includes(e.key)
            ) {
              e.preventDefault()
              if (e.key === 'Escape') {
                e.stopPropagation()
                dismiss(body)
              } else if (e.key.startsWith('Arrow')) {
                setIndex((index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length)
                requestAnimationFrame(() =>
                  list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
                )
              } else void pick(items[Math.min(index, items.length - 1)])
              return
            }
            if (next.words && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
              if (e.key === 'Tab' || e.key === 'ArrowRight') {
                e.preventDefault()
                return write(next.take())
              }
              if (e.key === 'Escape') {
                e.stopPropagation()
                return void next.take()
              }
            }
            if (e.key === 'Escape' && talk.phase === 'speaking') {
              e.stopPropagation()
              return talk.own.hush()
            }
            if (e.key === 'Escape' && (aiming || target)) {
              e.stopPropagation()
              hand(undefined)
              return aim(false)
            }
            if (e.key === 'Backspace' && !body && target) return hand(undefined)
            if (e.key === 'ArrowUp' && !body) {
              const request = snapshot.messages.findLast((m) => m.role === 'user' || m.role === 'added')?.body
              if (request) {
                e.preventDefault()
                write(request.replace(/\n📎 [^\n]*$/, ''))
              }
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              if (canSend) void submit(busy && !room && (e.metaKey || e.ctrlKey))
            }
          }}
        />
        <div className="sendBar">
          <button
            className="iconButton"
            title={tr('addMore')}
            data-id="add"
            aria-haspopup="menu"
            onClick={(e) =>
              openMenu(e, [
                {
                  id: 'attach',
                  label: tr('attach'),
                  detail: tr('attachHelp'),
                  icon: <Paperclip />,
                  disabled: files.length >= attachmentLimit,
                  run: () => void run('attach', { sid }).then((found) => add(found || []))
                },
                canGrab && {
                  id: 'grab',
                  label: tr('grabPart'),
                  detail: tr('grabPartHelp'),
                  icon: <Scan />,
                  disabled: files.length >= attachmentLimit,
                  run: () => void grab()
                },
                bots.length > 0 && {
                  id: 'handMenu',
                  label: tr(room ? 'roomCall' : 'handMenu'),
                  detail: tr(room ? 'roomCallHelp' : 'handMenuHelp'),
                  icon: room ? <AtSign /> : <CornerUpRight />,
                  run: () => {
                    write((old) => old + (old && !/\s$/.test(old) ? ' ' : '') + '@')
                    input.current?.focus()
                  }
                },
                pursue && '-',
                pursue && {
                  id: 'planFirst',
                  label: tr('planFirst'),
                  detail: tr(snapshot.access === 'read' ? 'needsEdit' : 'planFirstHelp'),
                  icon: <ListChecks />,
                  checked: planning || undefined,
                  disabled: snapshot.access === 'read',
                  run: () => {
                    void run('trait', { sid, id: 'mode', value: planning ? '' : 'plan' })
                    input.current?.focus()
                  }
                },
                pursue && {
                  id: 'aim',
                  label: tr('goalSet'),
                  detail: tr(pursues ? 'goalSetHelp' : 'needsEdit'),
                  icon: <Target />,
                  disabled: !pursues,
                  run: () => {
                    hand(undefined)
                    aim(true)
                    input.current?.focus()
                  }
                },
                pursue && {
                  id: 'review',
                  label: tr('reviewSet'),
                  detail: tr(pursues ? 'reviewSetHelp' : 'needsEdit'),
                  icon: <Flag />,
                  disabled: !pursues,
                  run: () => review(true)
                },
                pursue && thread.provider === 'claude' && '-',
                pursue &&
                  thread.provider === 'claude' && {
                    id: 'team',
                    label: tr('teamOpen'),
                    detail: tr('teamOpenHelp'),
                    icon: <Users />,
                    run: () => {
                      props.team(body)
                      write('')
                    }
                  }
              ])
            }
          >
            <Plus />
          </button>
          {!thread.bot && !target && !room && (
            <ChatSchedule key={sid} data={snapshot} run={run} manage={() => execute('schedule')} />
          )}
          <span className="grow" />
          {(snapshot.room || snapshot.totals.i != null) && !target && !room && (
            <RoomRing
              room={snapshot.room}
              totals={snapshot.totals}
              canShorten={snapshot.access !== 'read' && snapshot.commands.some((x) => x.name === 'compact')}
              {...{ sid, run, busy }}
            />
          )}
          {!target && !room && (
            <ModelBar
              manageAccounts={props.manageAccounts}
              key={sid + 'model'}
              {...{ thread, snapshot, run, busy }}
            />
          )}
          {hasScreen(thread.provider) && !thread.bot && !room && !target && !talking && (
            <button
              className="iconButton"
              data-id="ownScreen"
              data-keys={keyLabel(props.keys.ownScreen)}
              title={tr('ownScreen')}
              onClick={() => execute('ownScreen')}
            >
              <SquareTerminal />
            </button>
          )}
          {snapshot.canDictate && !talking && (
            <button
              data-id="voice"
              aria-pressed={recording}
              title={tr(recording ? 'stop' : 'voice')}
              className="iconButton"
              onClick={() => execute('voice')}
            >
              {recording ? <Square /> : <Mic />}
            </button>
          )}
          {busy && (
            <button
              className="stopButton"
              data-id="stop"
              title={tr(room ? 'roomStop' : 'stop')}
              onClick={() => run('stop', { sid })}
            >
              <Square />
            </button>
          )}
          {busy && !room && !aiming && !target && wants && (
            <button
              className="iconButton"
              data-id="interrupt"
              data-keys={keyLabel('⏎')}
              disabled={!canSend}
              onClick={() => void submit(true)}
              title={tr(snapshot.steers ? 'steer' : 'interrupt')}
            >
              <Zap />
            </button>
          )}
          {talking && <TalkControls talk={talk} lang={locale} />}
          {!talking &&
          !busy &&
          !wants &&
          snapshot.canDictate &&
          !room &&
          !target &&
          !aiming &&
          !recording &&
          !props.sending &&
          !blocked ? (
            <TalkStart talk={talk} />
          ) : (
            (talking ? wants : !busy || wants) && (
              <button
                className="sendButton primary"
                data-id="send"
                disabled={!canSend}
                onClick={() => void submit()}
                title={
                  target
                    ? tr('giveTo').replace('{name}', target.name)
                    : tr(busy && !room ? 'queueNow' : 'send')
                }
              >
                {props.sending || starting ? (
                  <i className="spinner" />
                ) : target ? (
                  <CornerUpRight />
                ) : busy && !room ? (
                  <ListPlus />
                ) : (
                  <ArrowUp />
                )}
              </button>
            )
          )}
        </div>
      </div>
      {gate?.approval && !blocked && !room && (
        <p className="gateNote">
          <ShieldCheck />
          {tr('gateApproval')}
        </p>
      )}
    </div>
  )
}
/** Where the work happens and what it may do, tucked behind the upper edge of the card. */
function Tray({
  snapshot,
  thread,
  room,
  checkout,
  run,
  busy,
  handed,
  execute
}: Pick<Props, 'snapshot' | 'thread' | 'room' | 'checkout' | 'run' | 'execute'> & {
  busy: boolean
  /** A bot takes the next words, with its own permission. */
  handed: boolean
}) {
  const { kept } = snapshot
  return (
    <div className="tray">
      <button
        data-id="placeChip"
        data-kept={!!kept && (kept.instructed || kept.sources + kept.memories > 0)}
        title={
          tr('place') + (kept ? ` · ${tr('sources')} ${kept.sources} · ${tr('memory')} ${kept.memories}` : '')
        }
        onClick={() => execute('place')}
      >
        <NotebookPen />
        <span className="clip">{folderName(thread.root)}</span>
      </button>
      {checkout?.branch && (
        <button data-id="branchChip" title={thread.root} onClick={() => execute('git')}>
          <GitBranch />
          <span className="clip">{checkout.branch}</span>
        </button>
      )}
      {room ? (
        <RoomModeButton {...{ room, run }} />
      ) : (
        !handed && <AccessChip {...{ sid: thread.id, provider: thread.provider, busy, snapshot, run }} />
      )}
      {!!snapshot.unlinked?.length && (
        <button data-id="unlinked" title={snapshot.unlinked.join(', ')} onClick={() => execute('tools')}>
          <Unplug />
          <span className="clip">
            <Counted name="toolsUnlinked" n={snapshot.unlinked.length} />
          </span>
        </button>
      )}
    </div>
  )
}
