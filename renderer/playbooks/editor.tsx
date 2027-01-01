import { useRef, useState } from 'react'
import { ArrowLeft, BriefcaseBusiness, FolderInput, Plus, Quote, Save, Send, X } from 'lucide-react'
import type { Artifact, Release } from '../../core/playbooks/library'
import type { LibraryState } from '../../shared/playbooks/actions'
import type { Request } from '../../shared/ipc'
import type { Run, Snapshot } from '../../shared/model'
import { themes } from '../../shared/theme'
import { tr } from '../i18n'
import { ColorField } from '../settings/colorField'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { Content, kindList, kinds, Reach, readSteps, readTool, type Kind } from './content'

export type Send = (command: Request<'library'>['command']) => Promise<LibraryState | undefined>
type Step = { id: number; text: string }
type Way = 'mcp' | 'stdio' | 'http'
let nextStep = 1
const step = (text = ''): Step => ({ id: nextStep++, text })

/** Name and purpose written at the top of a SKILL.md, and the text below them. */
function frontMatter(text: string) {
  const [, head = '', body = text] = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/) ?? []
  const read = (key: string) =>
    head.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))?.[1].replace(/^["']|["']$/g, '')
  return { name: read('name'), description: read('description'), body: body.trim() }
}
export function ItemEditor({
  sid,
  run,
  send,
  snapshot,
  state,
  from,
  kind: first,
  managed,
  close
}: {
  sid: number
  run: Run
  send: Send
  snapshot: Snapshot
  state: LibraryState
  /** An earlier version to continue from. */
  from?: Release
  kind: Kind
  managed: boolean
  close: (saved?: string) => void
}) {
  const spec = from?.kind === 'tool' ? readTool(from.body) : undefined
  const plan = from?.kind === 'playbook' ? readSteps(from.body) : undefined
  const [kind, setKind] = useState<Kind>(from?.kind ?? first)
  const [name, setName] = useState(from?.name ?? '')
  const [description, setDescription] = useState(from?.description ?? '')
  const [body, setBody] = useState(from && ['skill', 'plugins'].includes(from.kind) ? from.body : '')
  const [steps, setSteps] = useState<Step[]>(() => (plan?.steps ?? ['']).map(step))
  const [uses, setUses] = useState<string[]>(plan ? [...plan.skills, ...plan.tools] : [])
  const [work, setWork] = useState('')
  const [way, setWay] = useState<Way>(spec?.kind ?? 'mcp')
  const [address, setAddress] = useState(
    spec ? (spec.kind === 'stdio' ? [spec.command, ...spec.args].join(' ') : spec.url) : ''
  )
  const [method, setMethod] = useState<'GET' | 'POST'>(spec?.kind === 'http' ? spec.method : 'GET')
  const [color, setColor] = useState(themes.light.accent)
  const [checked, setChecked] = useState<Release>()
  const [busy, wait] = useState(false)
  const rows = useRef<HTMLOListElement>(null)
  const versions = state.entries
    .filter((x) => x.kind === kind && x.name === name.trim())
    .map((x) => x.version)
  const version = Math.max(0, ...versions) + 1
  const others = state.entries.filter(
    (x, i, all) =>
      (x.kind === 'skill' || x.kind === 'tool') &&
      all.findIndex((y) => y.kind === x.kind && y.name === x.name) === i
  )
  const named = (type: Kind) => uses.filter((x) => others.some((y) => y.kind === type && y.name === x))
  const content = () => {
    if (kind === 'theme') return JSON.stringify({ ...themes.light, accent: color })
    if (kind === 'playbook')
      return JSON.stringify({
        steps: steps.map((x) => x.text.trim()).filter(Boolean),
        tools: named('tool'),
        skills: named('skill')
      })
    if (kind !== 'tool') return body
    const [command, ...args] = address.trim().split(/\s+/)
    return JSON.stringify(
      way === 'stdio'
        ? { kind: way, command, args }
        : { kind: way, url: address.trim(), ...(way === 'http' && { method }) }
    )
  }
  const filled =
    !!name.trim() &&
    (kind === 'theme' ||
      (kind === 'playbook'
        ? steps.some((x) => x.text.trim())
        : kind === 'tool'
          ? address.trim()
          : body.trim()))
  async function attempt(command: Request<'library'>['command']) {
    wait(true)
    const next = await send(command)
    wait(false)
    return next
  }
  const artifact = (): Artifact => ({
    kind,
    name: name.trim(),
    description: description.trim(),
    body: content(),
    version,
    work,
    permissions: []
  })
  async function finish(action: 'save' | 'propose') {
    if (!checked) return
    const { digest } = checked
    const saved = await attempt({ action, artifact: { ...artifact(), permissions: checked.permissions } })
    if (!saved) return
    // Something made here is meant to be used here, so it does not wait for another press.
    if (action === 'save' && saved.entries.some((x) => x.digest === digest && x.eligible))
      await send({ action: 'enable', hash: digest })
    toast(tr(action === 'save' ? 'keptForMe' : 'sentToReview'), { kind: 'done' })
    close(digest)
  }
  const focusRow = (at: number) =>
    requestAnimationFrame(() => rows.current?.querySelectorAll('input')[Math.max(0, at)]?.focus())
  function stepKeys(e: React.KeyboardEvent, i: number) {
    if (e.nativeEvent.isComposing) return
    const move = e.altKey && (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0)
    if (e.key === 'Enter') {
      e.preventDefault()
      setSteps((old) => [...old.slice(0, i + 1), step(), ...old.slice(i + 1)])
      focusRow(i + 1)
    } else if (e.key === 'Backspace' && !steps[i].text && steps.length > 1) {
      e.preventDefault()
      setSteps((old) => old.filter((_, at) => at !== i))
      focusRow(i - 1)
    } else if (move && steps[i + move]) {
      e.preventDefault()
      setSteps((old) => {
        const next = [...old]
        ;[next[i], next[i + move]] = [next[i + move], next[i]]
        return next
      })
      focusRow(i + move)
    }
  }
  async function bring(e: React.MouseEvent) {
    const target = e.currentTarget
    const files = (await attempt({ action: 'discover' }))?.files ?? []
    if (!files.length) return toast(tr('nothingToBring'))
    openMenu(
      target,
      files.map((file) => ({
        label: file,
        run: async () => {
          const text = await run('read', { sid, file })
          if (text === undefined) return
          const found = frontMatter(text)
          setBody(found.body)
          if (!name.trim()) setName(found.name ?? file.split('/').at(-2) ?? file)
          if (!description.trim()) setDescription(found.description ?? '')
        }
      }))
    )
  }
  return (
    <Modal
      title={checked ? checked.name : from ? tr('newVersion') + ' · ' + from.name : tr('makeItem')}
      close={() => close()}
      busy={busy}
      wide
      id="itemEditor"
    >
      {checked ? (
        <div className="dialogForm">
          <p>{tr('checkBeforeSave')}</p>
          <Reach item={checked} />
          <Content item={checked} />
          <footer className="modalFoot">
            <button onClick={() => setChecked(undefined)}>
              <ArrowLeft />
              {tr('back')}
            </button>
            <span className="grow" />
            {managed && (
              <button data-id="proposeItem" disabled={busy} onClick={() => finish('propose')}>
                <Send />
                {tr('propose')}
              </button>
            )}
            <button data-id="saveItem" className="primary" disabled={busy} onClick={() => finish('save')}>
              {busy ? <i className="spinner" /> : <Save />}
              {tr('keepForMe')}
            </button>
          </footer>
        </div>
      ) : (
        <form
          className="dialogForm"
          onSubmit={async (e) => {
            e.preventDefault()
            setChecked((await attempt({ action: 'validate', artifact: artifact() }))?.preview)
          }}
        >
          {!from && (
            <div className="kindPick" role="radiogroup" aria-label={tr('unitKind')}>
              {kindList.map((key) => {
                const Icon = kinds[key]
                return (
                  <button
                    type="button"
                    role="radio"
                    key={key}
                    data-kind={key}
                    aria-checked={kind === key}
                    onClick={() => setKind(key)}
                  >
                    <Icon />
                    <b>{tr(key)}</b>
                    <small>
                      {tr(
                        {
                          skill: 'skillIs',
                          playbook: 'playbookIs',
                          tool: 'toolIs',
                          plugins: 'pluginIs',
                          theme: 'themeIs'
                        }[key]
                      )}
                    </small>
                  </button>
                )
              })}
            </div>
          )}
          <div className="formPair">
            <label className="field">
              {tr('itemName')}
              <input
                name="itemName"
                required
                maxLength={120}
                autoFocus
                readOnly={!!from}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field">
              {tr('whenToUse')}
              <input
                name="itemPurpose"
                maxLength={1200}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          </div>
          {kind === 'skill' && (
            <div className="field">
              <span className="row">
                <span className="grow">{tr('whatToTell')}</span>
                {snapshot.messages.length > 0 && (
                  <button
                    type="button"
                    className="quietButton"
                    onClick={() =>
                      setBody(snapshot.messages.findLast((x) => x.role === 'assistant')?.body ?? '')
                    }
                  >
                    <Quote />
                    {tr('quoteLast')}
                  </button>
                )}
                <button type="button" className="quietButton" data-id="bringItem" onClick={bring}>
                  <FolderInput />
                  {tr('bringFromFolder')}
                </button>
              </span>
              <textarea
                name="itemBody"
                required
                rows={9}
                maxLength={60000}
                aria-label={tr('whatToTell')}
                placeholder={tr('skillHint')}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>
          )}
          {kind === 'playbook' && (
            <>
              <div className="field">
                <span className="row">
                  <span className="grow">{tr('stepsInOrder')}</span>
                  <button
                    type="button"
                    className="quietButton"
                    onClick={async () => {
                      const item = await run('workItem', { sid })
                      if (!item) return
                      if (item.state !== 'done') return toast(tr('finishWorkFirst'))
                      setWork(item.id)
                      if (!name.trim()) setName(item.request.slice(0, 100))
                      setSteps(item.evidence.map((x) => step(x.value.slice(0, 120))))
                    }}
                  >
                    <BriefcaseBusiness />
                    {tr('fromFinishedWork')}
                  </button>
                </span>
                <ol className="stepList" ref={rows}>
                  {steps.map((x, i) => (
                    <li key={x.id}>
                      <i>{i + 1}</i>
                      <input
                        aria-label={tr('stepsInOrder') + ' ' + (i + 1)}
                        maxLength={120}
                        value={x.text}
                        placeholder={i ? '' : tr('stepHint')}
                        onChange={(e) =>
                          setSteps((old) =>
                            old.map((y) => (y.id === x.id ? { ...y, text: e.target.value } : y))
                          )
                        }
                        onKeyDown={(e) => stepKeys(e, i)}
                      />
                      {steps.length > 1 && (
                        <button
                          type="button"
                          className="iconButton"
                          title={tr('removeRule')}
                          onClick={() => setSteps((old) => old.filter((y) => y.id !== x.id))}
                        >
                          <X />
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  className="quietButton addStep"
                  onClick={() => {
                    setSteps((old) => [...old, step()])
                    focusRow(steps.length)
                  }}
                >
                  <Plus />
                  {tr('addStep')}
                </button>
              </div>
              {others.length > 0 && (
                <div className="field">
                  {tr('usesThese')}
                  <div className="chips" role="group" aria-label={tr('usesThese')}>
                    {others.map((x) => {
                      const Icon = kinds[x.kind]
                      const on = uses.includes(x.name)
                      return (
                        <button
                          type="button"
                          key={x.digest}
                          aria-pressed={on}
                          onClick={() => setUses(on ? uses.filter((y) => y !== x.name) : [...uses, x.name])}
                        >
                          <Icon />
                          {x.name}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </>
          )}
          {kind === 'tool' && (
            <>
              <div className="field">
                {tr('howToReach')}
                <div className="row wrap">
                  <div className="segments" role="group" aria-label={tr('howToReach')}>
                    {(['mcp', 'stdio', 'http'] as const).map((x) => (
                      <button type="button" key={x} aria-pressed={way === x} onClick={() => setWay(x)}>
                        {x === 'mcp' ? 'MCP' : x === 'http' ? 'HTTP' : tr('localProgram')}
                      </button>
                    ))}
                  </div>
                  {way === 'http' && (
                    <div className="segments" role="group" aria-label="HTTP">
                      {(['GET', 'POST'] as const).map((x) => (
                        <button
                          type="button"
                          key={x}
                          aria-pressed={method === x}
                          onClick={() => setMethod(x)}
                        >
                          {x}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <label className="field">
                {tr(way === 'stdio' ? 'programLine' : 'urlDb')}
                <input
                  className="mono"
                  required
                  value={address}
                  placeholder={way === 'stdio' ? 'mcp-server --stdio' : 'https://example.org/mcp'}
                  onChange={(e) => setAddress(e.target.value)}
                />
                {way !== 'stdio' && <small>{tr('noKeysHere')}</small>}
              </label>
            </>
          )}
          {kind === 'theme' && <ColorField label={tr('accent')} value={color} onChange={setColor} />}
          {kind === 'plugins' && (
            <div className="field">
              <span className="row">
                <span className="grow">JSON</span>
                <button
                  type="button"
                  className="quietButton"
                  onClick={() => {
                    setName('Count')
                    setBody(JSON.stringify({ name: 'Count', permissions: ['tool'], tool: 'count' }, null, 2))
                  }}
                >
                  {tr('insertSample')}
                </button>
              </span>
              <textarea
                name="itemBody"
                className="mono"
                required
                rows={7}
                aria-label="JSON"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>
          )}
          <footer className="modalFoot">
            <small className="grow">{tr('versionN').replace('{n}', String(version))}</small>
            <button type="button" onClick={() => close()}>
              {tr('cancelChoice')}
            </button>
            <button data-id="checkItem" className="primary" disabled={!filled || busy}>
              {busy && <i className="spinner" />}
              {tr('goCheck')}
            </button>
          </footer>
        </form>
      )}
    </Modal>
  )
}
