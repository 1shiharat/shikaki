import { useEffect, useRef, useState } from 'react'
import { FlaskConical, PackageOpen, Play, Plus, Settings2, Square } from 'lucide-react'
import {
  commandKinds,
  innerFile,
  noCommands,
  paneOf,
  taskOf,
  type CommandKind,
  type Commands
} from '../../core/work/commands'
import { fenced } from '../../core/text/terminal'
import type { NotificationArgs, Reply } from '../../shared/ipc'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'

const { call, listen } = window.shikaki
export const commandLook = {
  setup: { Icon: PackageOpen, label: 'cmdSetup', help: 'cmdSetupHelp', failed: 'cmdSetupFailed' },
  start: { Icon: Play, label: 'cmdStart', help: 'cmdStartHelp', failed: 'cmdStartFailed' },
  test: { Icon: FlaskConical, label: 'cmdTest', help: 'cmdTestHelp', failed: 'cmdTestFailed' }
} as const
export type Ended = Extract<NotificationArgs, ['ended', unknown]>[1]

/** What the AI is told about a command that failed. The person reads it before it is sent. */
export function failure({ words, code, tail }: Ended) {
  return tr('cmdTell').replace('{command}', words).replace('{code}', String(code)) + '\n\n' + fenced(tail)
}
/** The registered commands of one conversation that run now. */
export function useRunning(sid: number) {
  const [running, set] = useState<ReadonlySet<CommandKind>>(new Set())
  useEffect(() => {
    let live = true
    const read = () =>
      void call('terminals')
        .then((list) => {
          if (live) set(new Set(list.filter((x) => x.sid === sid).flatMap((x) => taskOf(x.pane) ?? [])))
        })
        .catch(() => undefined)
    read()
    const stop = listen((...[kind, data]) => {
      if ((kind === 'began' || kind === 'exit') && data.startsWith(sid + ':')) read()
    })
    return () => {
      live = false
      stop()
    }
  }, [sid])
  return running
}
/** Says how a command went, unless its own tab is on the screen and says so already. */
export function useCommandNews(on: {
  name: (sid: number) => string
  show: (sid: number, task: CommandKind) => void
  tell: (sid: number, text: string) => void
  browse: (sid: number, port: number) => void
}) {
  const latest = useRef(on)
  latest.current = on
  useEffect(
    () =>
      listen((...[kind, data]) => {
        if (kind === 'serving')
          return toast(
            latest.current.name(data.sid) + tr('cmdServing').replace('{port}', String(data.port)),
            {
              kind: 'done',
              action: { label: tr('openIt'), run: () => latest.current.browse(data.sid, data.port) }
            }
          )
        if (kind !== 'ended' || data.past || data.stopped) return
        const { sid, task, code } = data
        if (document.querySelector(`.terminalPane[data-owner="${sid}:${paneOf(task)}"]:not([hidden])`)) return
        const name = latest.current.name(sid)
        if (!code)
          return task === 'start'
            ? undefined
            : toast(name + tr(task === 'test' ? 'cmdPassed' : 'cmdReady'), { kind: 'done' })
        toast(name + tr(commandLook[task].failed), {
          kind: 'error',
          action:
            task === 'test'
              ? { label: tr('cmdToAI'), run: () => latest.current.tell(sid, failure(data)) }
              : { label: tr('cmdShow'), run: () => latest.current.show(sid, task) }
        })
      }),
    []
  )
}
/** The commands of a folder below a button. Without any, the window to set them opens at once. */
export async function commandMenu(
  from: Element,
  on: {
    sid: number
    project: number
    run: Run
    launch: (task: CommandKind) => void
    show: (task: CommandKind) => void
    edit: () => void
  }
) {
  const [kept, live] = await Promise.all([
    on.run('commands', { project: on.project }),
    call('terminals').catch(() => [])
  ])
  if (!kept) return
  const set = commandKinds.filter((task) => kept.commands[task])
  if (!set.length) return on.edit()
  const running = live.filter((x) => x.sid === on.sid).flatMap((x) => taskOf(x.pane) ?? [])
  openMenu(from, [
    ...set.map((task) => {
      const { Icon, label } = commandLook[task]
      const busy = running.includes(task)
      return {
        label: tr(label),
        id: 'run-' + task,
        icon: busy ? <i className="spinner" /> : <Icon />,
        hint: busy ? tr('cmdRunning') : undefined,
        detail: kept.commands[task],
        run: () => (busy ? on.show(task) : on.launch(task))
      }
    }),
    '-',
    ...running.map((task) => ({
      label: tr('cmdStopOne').replace('{name}', tr(commandLook[task].label)),
      id: 'stop-' + task,
      icon: <Square />,
      run: () => void call('kill', { sid: on.sid, pane: paneOf(task) })
    })),
    '-',
    { label: tr('cmdEdit'), id: 'editCommands', icon: <Settings2 />, run: on.edit }
  ])
}
/** Sets what a repository is prepared, started and tested with. */
export function CommandForm({
  project,
  run,
  close,
  saved
}: {
  project: number
  run: Run
  close: () => void
  saved?: (value: Commands) => void
}) {
  const [found, setFound] = useState<Reply<'commands'>>()
  const [value, setValue] = useState<Commands>(noCommands)
  const [extra, setExtra] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void run('commands', { project }).then((x) => {
      if (!x) return close()
      setFound(x)
      setValue(x.commands)
    })
  }, [project])
  const change = (next: Partial<Commands>) => setValue((old) => ({ ...old, ...next }))
  const files = [...new Set([...(found?.local ?? []), ...value.copy])]
  const more = extra.trim()
  const wrong = !!more && !innerFile.safeParse(more).success
  const full = value.copy.length >= 20
  const add = () => {
    if (!more || wrong || full) return false
    change({ copy: [...new Set([...value.copy, more])] })
    setExtra('')
    return true
  }
  async function submit() {
    if (!found || busy || wrong) return
    // A name that was typed but not yet added is meant as well.
    const next = more && !full ? { ...value, copy: [...new Set([...value.copy, more])] } : value
    setBusy(true)
    const done = await run('saveCommands', { project, commands: next })
    setBusy(false)
    if (!done) return
    saved?.(next)
    close()
  }
  return (
    <Modal title={tr('commandsTitle')} close={close} busy={busy} id="commandsDialog">
      <form
        className="treeForm commandForm"
        aria-busy={!found}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <p className="quiet">{tr('commandsHelp').replace('{name}', found?.name ?? '…')}</p>
        {commandKinds.map((task) => {
          const { Icon, label, help } = commandLook[task]
          const idea = found?.suggested[task]
          return (
            <div className="field" key={task}>
              <label htmlFor={'command-' + task}>
                {tr(label)}
                <small>{tr(help)}</small>
              </label>
              <span className="inputIcon">
                <Icon />
                <input
                  id={'command-' + task}
                  name={task}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={500}
                  disabled={!found}
                  value={value[task]}
                  onChange={(e) => change({ [task]: e.target.value })}
                />
              </span>
              {idea && idea !== value[task] && (
                <button
                  type="button"
                  className="commandIdea"
                  data-suggest={task}
                  title={tr('cmdUse')}
                  onClick={() => change({ [task]: idea })}
                >
                  <Plus />
                  <code>{idea}</code>
                </button>
              )}
            </div>
          )
        })}
        <div className="field">
          <span>{tr('cmdFiles')}</span>
          <small>{tr('cmdFilesHelp')}</small>
          {files.length > 0 && (
            <div className="chips" role="group" aria-label={tr('cmdFiles')}>
              {files.map((file) => {
                const on = value.copy.includes(file)
                return (
                  <button
                    key={file}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && full}
                    onClick={() =>
                      change({ copy: on ? value.copy.filter((x) => x !== file) : [...value.copy, file] })
                    }
                  >
                    {file}
                  </button>
                )
              })}
            </div>
          )}
          <span className="inputIcon" data-wrong={wrong}>
            <Plus />
            <input
              name="extraFile"
              spellCheck={false}
              autoComplete="off"
              maxLength={300}
              disabled={!found || full}
              aria-label={tr('cmdFileOther')}
              placeholder={tr('cmdFileOther')}
              aria-invalid={wrong}
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing || !more) return
                e.preventDefault()
                add()
              }}
            />
          </span>
          {wrong && (
            <p className="fieldError" role="alert">
              {tr('cmdFileWrong')}
            </p>
          )}
        </div>
        <label className="wayRow">
          <span>
            {tr('cmdAuto')}
            <small>{tr('cmdAutoHelp')}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            data-id="autoSetup"
            disabled={!found}
            checked={value.auto}
            onChange={(e) => change({ auto: e.target.checked })}
          />
        </label>
        <div className="modalFoot">
          <small className="grow">{tr('cmdStays')}</small>
          <button type="button" disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button className="primary" data-id="saveCommands" disabled={!found || busy || wrong}>
            {busy && <i className="spinner" />}
            {tr('save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
