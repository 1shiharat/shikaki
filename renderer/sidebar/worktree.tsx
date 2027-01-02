import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, FolderGit2, GitBranch, Minus, Plus, Settings2, Trash2 } from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import type { Reply, Payload } from '../../shared/ipc'
import { branchFolder, type Removal } from '../../shared/worktree'
import { modelTitle, pickerModels } from '../../shared/modelChoices'
import { accesses, type Access } from '../../shared/catalog'
import { accessLook } from '../sessions/access'
import { tr, providerName } from '../i18n'
import { dirty } from '../files/documents'
import { Modal } from '../shell/modal'
import { ProviderMark } from '../shell/providerMark'
import { CommandForm } from '../work/commands'
import { issueBranch, type HubDetail } from '../../shared/hub'
import { issueRequest } from '../git/hub'

type Agent = Payload<'startTree'>['agents'][number]
const suggest = (text: string) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-')
    .slice(0, 6)
    .join('-')
    .slice(0, 48)
/** Start the same request in one or more fresh worktrees. */
export function NewTree({
  snapshot,
  run,
  project,
  issue,
  close,
  created
}: {
  snapshot: Snapshot
  run: Run
  project: number
  /** What the work begins with. Its text can be read and changed before anything is sent. */
  issue?: HubDetail
  close: () => void
  created: () => void
}) {
  const [options, setOptions] = useState<Reply<'treeOptions'>>()
  const [branch, setBranch] = useState(issue ? issueBranch(issue.number, issue.title) : '')
  const [named, setNamed] = useState(!!issue)
  const [base, setBase] = useState('')
  const [prompt, setPrompt] = useState(issue ? issueRequest(issue) : '')
  const [access, setAccess] = useState<Access>(snapshot.access)
  const [prepare, setPrepare] = useState(false)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const current = snapshot.t
  const [agents, setAgents] = useState<Agent[]>([
    { provider: current?.provider || 'local', model: current?.model || '', effort: current?.effort || '' }
  ])
  useEffect(() => {
    let live = true
    void run('treeOptions', { project }).then((value) => {
      if (!live) return
      if (!value) return close()
      setOptions(value)
      setBase(value.base)
      setPrepare(value.commands.auto)
    })
    return () => {
      live = false
    }
  }, [project])
  // The first words of the request make a good branch name until the person writes their own.
  const automatic = useMemo(() => {
    const seed = suggest(prompt) || 'work'
    const taken = new Set(options?.branches)
    let name = 'agent/' + seed
    for (let i = 2; taken.has(name); i++) name = `agent/${seed}-${i}`
    return name
  }, [prompt, options])
  const name = named ? branch.trim() : automatic
  const taken = !!options?.branches.includes(name)
  const wrong = !!name && (/[\s~^:?*[\\]|\.\.|@\{|^[-/.]|[/.]$|\/\/|\.lock$/.test(name) || taken)
  const policy = snapshot.org?.policy
  const usable = snapshot.providers.filter(
    (p) => p !== 'local' && (!policy?.providers?.length || policy.providers.includes(p))
  )
  const answering = usable.filter((p) => snapshot.ready.includes(p) || agents.some((x) => x.provider === p))
  const choices = answering.length ? answering : usable.length ? usable : snapshot.providers
  const change = (i: number, next: Partial<Agent>) =>
    setAgents(agents.map((x, at) => (at === i ? { ...x, ...next } : x)))
  async function submit() {
    if (!name || wrong || !base || busy) return
    setBusy(true)
    try {
      if (
        await run('startTree', {
          project,
          branch: name,
          base,
          prompt: prompt.trim() || undefined,
          access,
          prepare: prepare && !!options?.commands.setup,
          issue: issue && { number: issue.number, title: issue.title, url: issue.url },
          agents
        })
      )
        created()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={tr('newWorktree')} close={close} busy={busy} wide id="newTreeDialog">
      <form
        className="treeForm"
        aria-busy={!options}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            void submit()
          }
        }}
      >
        <label className="field">
          <span>{tr('firstRequest')}</span>
          <textarea
            autoFocus
            rows={3}
            maxLength={200000}
            data-long={!!issue}
            placeholder={tr('firstRequestHint')}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </label>
        <div className="fieldPair">
          <label className="field">
            <span>{tr('branchName')}</span>
            <span className="inputIcon" data-wrong={wrong}>
              <GitBranch />
              <input
                name="branch"
                spellCheck={false}
                autoComplete="off"
                maxLength={200}
                value={named ? branch : automatic}
                aria-invalid={wrong}
                onChange={(e) => {
                  setNamed(!!e.target.value)
                  setBranch(e.target.value)
                }}
              />
            </span>
          </label>
          <label className="field">
            <span>{tr('branchFrom')}</span>
            <select name="base" value={base} onChange={(e) => setBase(e.target.value)}>
              {options?.branches.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </div>
        {wrong && (
          <p className="fieldError" role="alert">
            {tr(taken ? 'branchTaken' : 'branchInvalid')}
          </p>
        )}
        <fieldset className="agentPicks">
          <legend>{tr('whoWorks')}</legend>
          {agents.map((agent, i) => (
            <div className="agentPick" key={i}>
              <ProviderMark name={agent.provider} />
              <select
                aria-label={tr('provider')}
                value={agent.provider}
                onChange={(e) => change(i, { provider: e.target.value, model: '', effort: '' })}
              >
                {[...new Set([agent.provider, ...choices])].map((p) => (
                  <option key={p} value={p}>
                    {providerName(p)}
                  </option>
                ))}
              </select>
              <select
                aria-label={tr('model')}
                value={agent.model}
                onChange={(e) => change(i, { model: e.target.value })}
              >
                <option value="">{tr('auto')}</option>
                {[
                  ...new Set([
                    ...(agent.model ? [agent.model] : []),
                    ...pickerModels(snapshot, agent.provider)
                  ])
                ]
                  .filter((m) => m && (!policy?.models?.length || policy.models.includes(m)))
                  .map((m) => (
                    <option key={m} value={m}>
                      {modelTitle(snapshot, agent.provider, m)}
                    </option>
                  ))}
              </select>
              {agents.length > 1 && (
                <button
                  type="button"
                  className="iconButton"
                  title={tr('removeAgent')}
                  onClick={() => setAgents(agents.filter((_, at) => at !== i))}
                >
                  <Minus />
                </button>
              )}
            </div>
          ))}
          {agents.length < 4 && (
            <button
              type="button"
              className="quietButton"
              data-id="addAgent"
              onClick={() => {
                const next = choices.find((p) => !agents.some((x) => x.provider === p)) || choices[0]
                setAgents([...agents, { provider: next, model: '', effort: '' }])
              }}
            >
              <Plus />
              {tr('addAgent')}
            </button>
          )}
          {agents.length > 1 && <small>{tr('compareHint')}</small>}
        </fieldset>
        <div className="field">
          {tr('accessTitle')}
          <div className="segments" role="group" aria-label={tr('accessTitle')}>
            {accesses.map((x) => {
              const { Icon, label } = accessLook(x, 'claude')
              return (
                <button key={x} type="button" aria-pressed={access === x} onClick={() => setAccess(x)}>
                  <Icon />
                  {tr(label)}
                </button>
              )
            })}
          </div>
          <small className={access === 'full' ? 'warnText' : ''}>
            {tr(accessLook(access, agents[0].provider).help)}
          </small>
        </div>
        {options && (
          <div className="field">
            <span>{tr('cmdSetup')}</span>
            {options.commands.setup ? (
              <label className="checkField">
                <input
                  type="checkbox"
                  data-id="prepareTree"
                  checked={prepare}
                  onChange={(e) => setPrepare(e.target.checked)}
                />
                <span className="prepareWords">
                  {tr('cmdFirst')}
                  <code title={options.commands.setup}>{options.commands.setup}</code>
                </span>
              </label>
            ) : (
              <small>{tr('cmdNoSetup')}</small>
            )}
            {options.commands.copy.length > 0 && (
              <small title={options.commands.copy.join('\n')}>
                {tr('cmdCopies').replace('{files}', options.commands.copy.join(', '))}
              </small>
            )}
            <button
              type="button"
              className="quietButton"
              data-id="editCommands"
              onClick={() => setEditing(true)}
            >
              <Settings2 />
              {tr('cmdEdit')}
            </button>
          </div>
        )}
        <div className="modalFoot">
          <small className="clip grow" title={options && options.folder + '/' + branchFolder(name)}>
            <FolderGit2 />
            {options ? options.folder.split(/[\\/]/).pop() + '/' + branchFolder(name) : tr('loading')}
          </small>
          <button type="button" disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button
            className="primary"
            data-id="startTree"
            disabled={!options || !name || wrong || !base || busy}
          >
            {busy && <i className="spinner" />}
            {tr(prompt.trim() ? 'startWork' : 'createTree')}
          </button>
        </div>
      </form>
      {editing && (
        <CommandForm
          {...{ project, run }}
          close={() => setEditing(false)}
          saved={(commands) => {
            setOptions((old) => old && { ...old, commands })
            setPrepare(commands.auto)
          }}
        />
      )}
    </Modal>
  )
}
const stops = {
  main: 'stopMain',
  running: 'stopRunning',
  queued: 'stopQueued',
  scheduled: 'stopScheduled',
  locked: 'stopLocked',
  nested: 'stopNested',
  bot: 'stopBot'
}
/** Show exactly what would be lost before a worktree is removed. */
export function RemoveTree({
  run,
  project,
  close,
  removed
}: {
  run: Run
  project: number
  close: () => void
  removed: () => void
}) {
  const [review, setReview] = useState<Removal>()
  const [discard, setDiscard] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = () =>
    run('treeReview', { project }).then((value) => {
      if (value) setReview(value)
      else close()
    })
  useEffect(() => void load(), [project])
  const unsaved = !!review && dirty(review.sessions)
  const losing = !!review && (review.changes.length > 0 || review.drafts > 0 || review.terminals > 0)
  async function submit() {
    if (!review) return
    setBusy(true)
    try {
      if (await run('treeRemove', { project, token: review.token, discard })) removed()
      else {
        // The folder changed since the list was made. Ask again with what is there now.
        setDiscard(false)
        await load()
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={tr('removeTree')} close={close} busy={busy} id="removeTreeDialog">
      {!review ? (
        <div className="skeletonLines" role="status" aria-label={tr('loading')}>
          <i />
          <i />
          <i />
        </div>
      ) : (
        <div className="treeForm">
          <div className="treeSummary">
            <GitBranch />
            <b className="clip">{review.branch}</b>
            <small className="clip" title={review.path}>
              {review.path}
            </small>
          </div>
          {[...review.stops, ...(unsaved ? ['unsaved'] : [])].length > 0 ? (
            <ul className="stopList" role="alert">
              {[...review.stops.map((x) => stops[x]), ...(unsaved ? ['unsaved'] : [])].map((x) => (
                <li key={x}>
                  <AlertTriangle />
                  {tr(x)}
                </li>
              ))}
            </ul>
          ) : (
            <>
              <dl className="lossList">
                {(
                  [
                    ['changes', review.changes.length],
                    ['unpushed', review.unpushed],
                    ['draft', review.drafts],
                    ['terminal', review.terminals],
                    ['ignoredFiles', review.ignored]
                  ] as const
                ).map(([key, count]) => (
                  <div key={key} data-some={count > 0}>
                    <dt>{tr(key)}</dt>
                    <dd>{count}</dd>
                  </div>
                ))}
              </dl>
              {review.changes.length > 0 && <pre className="lossFiles">{review.changes.join('\n')}</pre>}
              <p className="quiet">{tr('removeTreeHelp')}</p>
              {losing && (
                <label className="checkField danger">
                  <input
                    type="checkbox"
                    data-id="discardTree"
                    checked={discard}
                    onChange={(e) => setDiscard(e.target.checked)}
                  />
                  <span>{tr('discardWork')}</span>
                </label>
              )}
            </>
          )}
          <div className="modalFoot">
            <span className="grow" />
            <button disabled={busy} onClick={close}>
              {tr('cancelChoice')}
            </button>
            <button
              className="dangerButton"
              data-id="confirmRemoveTree"
              disabled={busy || unsaved || review.stops.length > 0 || (losing && !discard)}
              onClick={submit}
            >
              {busy ? <i className="spinner" /> : <Trash2 />}
              {tr('removeTreeNow')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
