import { useEffect, useMemo, useState } from 'react'
import { Cable, Check, Ellipsis, Globe, Import, Plus, SquareTerminal, X } from 'lucide-react'
import {
  readPasted,
  serverName,
  serverPlan,
  shownPlace,
  type Found,
  type ServerPlan
} from '../../core/agents/servers'
import type { Run } from '../../shared/model'
import type { SeenServer, ServerRow } from '../../shared/servers'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { Group, Row } from './parts'

type Open = { kind: 'paste' } | { kind: 'take' } | { kind: 'form'; name?: string; plan?: ServerPlan }
const icons = { program: <SquareTerminal />, url: <Globe /> }
const Keys = ({ keys }: { keys: string[] }) =>
  keys.length > 0 && (
    <span className="serverKeys">
      {keys.map((x) => (
        <code key={x}>{x}</code>
      ))}
    </span>
  )

/** The servers of tools that every agent gets. */
export function ToolServers({ run, sid }: { run: Run; sid?: number }) {
  const [rows, setRows] = useState<ServerRow[]>()
  const [open, setOpen] = useState<Open>()
  const take = (next?: ServerRow[]) => {
    if (!next) return false
    setRows(next)
    setOpen(undefined)
    return true
  }
  useEffect(() => void run('servers').then((x) => x && setRows(x)), [])
  const add = (
    <>
      <button data-id="takeServers" onClick={() => setOpen({ kind: 'take' })}>
        <Import />
        {tr('serversTake')}
      </button>
      <button data-id="addServer" onClick={() => setOpen({ kind: 'paste' })}>
        <Plus />
        {tr('add')}
      </button>
    </>
  )
  return (
    <Group
      id="toolServers"
      title={tr('servers')}
      help={tr('serversHelp')}
      action={<div className="row serverAdd">{add}</div>}
    >
      {rows?.length === 0 && <div className="groupEmpty">{tr('serversNone')}</div>}
      {rows?.map((x) => (
        <Row
          key={x.name}
          label={x.name}
          words={x.place}
          icon={icons[x.kind]}
          help={
            <>
              {x.place ? <code>{x.place}</code> : tr('serverLost')}
              <Keys keys={x.keys} />
              {x.sse && <span className="serverNote">{tr('serverOld')}</span>}
            </>
          }
        >
          <input
            type="checkbox"
            role="switch"
            aria-label={x.name}
            checked={x.on}
            disabled={!x.place}
            onChange={(e) => void run('switchServer', { name: x.name, on: e.target.checked }).then(take)}
          />
          <button
            className="iconButton"
            data-id="serverMenu"
            title={tr('more') + ' · ' + x.name}
            onClick={(e) =>
              openMenu(e, [
                {
                  label: tr('edit'),
                  id: 'editServer',
                  run: () =>
                    void run('serverPlan', { name: x.name }).then((plan) =>
                      setOpen({ kind: 'form', name: x.name, plan: plan ?? undefined })
                    )
                },
                {
                  label: tr('dropMark'),
                  id: 'dropServer',
                  danger: true,
                  run: async () => {
                    const words = tr('serverDrop').replace('{name}', x.name)
                    if (await verify(words, true, tr('dropMark'), undefined, true))
                      take(await run('dropServer', { name: x.name }))
                  }
                }
              ])
            }
          >
            <Ellipsis />
          </button>
        </Row>
      ))}
      {open?.kind === 'paste' && (
        <Paste
          names={(rows ?? []).map((x) => x.name)}
          close={() => setOpen(undefined)}
          form={() => setOpen({ kind: 'form' })}
          add={async (servers) => take(await run('addServers', { servers }))}
        />
      )}
      {open?.kind === 'take' && (
        <Take
          {...{ run, sid }}
          close={() => setOpen(undefined)}
          add={async (servers) => take(await run('takeServers', { sid, servers }))}
        />
      )}
      {open?.kind === 'form' && (
        <Form
          key={open.name}
          {...open}
          names={(rows ?? []).map((x) => x.name)}
          close={() => setOpen(undefined)}
          save={async (to, plan) =>
            take(
              open.name
                ? await run('editServer', { name: open.name, to, plan })
                : await run('addServers', { servers: [{ name: to, plan }] })
            )
          }
        />
      )}
    </Group>
  )
}
const whys = { form: 'serverForm', secretUrl: 'serverSecret', plain: 'serverPlain' }
const example = '{ "mcpServers": { … } }\nclaude mcp add … -- npx …\nhttps://…'

/** Takes what the page of a server tells people to paste, and shows what it would mean. */
function Paste({
  names,
  close,
  form,
  add
}: {
  names: string[]
  close: () => void
  form: () => void
  add: (servers: Omit<Found, 'note'>[]) => Promise<boolean>
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const { found, failed } = useMemo(() => readPasted(text), [text])
  const fresh = found.filter((x) => !names.includes(x.name))
  return (
    <Modal title={tr('serverAdd')} close={close} busy={busy} wide id="serverPaste">
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          await add(fresh.map(({ name, plan }) => ({ name, plan })))
          setBusy(false)
        }}
      >
        <label className="field">
          {tr('serverPaste')}
          <textarea
            className="mono"
            rows={6}
            spellCheck={false}
            placeholder={example}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <small>{tr('serverPasteHelp')}</small>
        </label>
        {found.length + failed.length > 0 && (
          <ul className="heldServers" aria-live="polite">
            {found.map((x) => (
              <li key={x.name} data-known={names.includes(x.name)}>
                {icons[x.plan.kind]}
                <div>
                  <b>{x.name}</b>
                  <code>{shownPlace(x.plan)}</code>
                  <Keys keys={Object.keys(x.plan.kind === 'program' ? x.plan.env : x.plan.headers)} />
                </div>
                <small>{names.includes(x.name) ? tr('serverKnown') : <Check />}</small>
              </li>
            ))}
            {failed.map((x, i) => (
              <li key={i} data-failed>
                <X />
                <div>
                  <b>{x.name || tr('serverUnread')}</b>
                  <span>{tr(whys[x.why])}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="notice" data-kind="info">
          <span>{tr('serverTrust')}</span>
        </p>
        <footer className="modalFoot">
          <button type="button" className="quietButton" data-id="serverByHand" onClick={form}>
            {tr('serverByHand')}
          </button>
          <span className="grow" />
          <button className="primary" data-id="confirmServers" disabled={busy || !fresh.length}>
            {tr('add')}
            {fresh.length > 1 && ' ' + fresh.length}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
/** Where a server was found, the way people know it. */
export const froms = { claude: 'Claude Code', codex: 'Codex', folder: '.mcp.json' }
/** Copies servers that Claude Code, Codex or the folder know. Their files are only read. */
function Take({
  run,
  sid,
  close,
  add
}: {
  run: Run
  sid?: number
  close: () => void
  add: (servers: { name: string; file: string }[]) => Promise<boolean>
}) {
  const [list, setList] = useState<{ seen: SeenServer[]; failed: string[] }>()
  const [picked, pick] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const keyOf = (x: SeenServer) => x.file + '\n' + x.name
  useEffect(() => {
    void run('seenServers', { sid }).then((x) => setList(x ?? { seen: [], failed: [] }))
  }, [])
  const chosen = list?.seen.filter((x) => picked.has(keyOf(x))) ?? []
  return (
    <Modal title={tr('serversTake')} close={close} busy={busy} wide id="serverTake">
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          await add(chosen.map(({ name, file }) => ({ name, file })))
          setBusy(false)
        }}
      >
        <p className="quiet">{tr('serversTakeHelp')}</p>
        {!list && <i className="spinner" />}
        {list && !list.seen.length && <div className="groupEmpty">{tr('serversTakeNone')}</div>}
        {list && list.seen.length > 0 && (
          <ul className="heldServers">
            {list.seen.map((x) => {
              const key = keyOf(x)
              // The same name in two places would be the same server here.
              const taken = !picked.has(key) && chosen.some((y) => y.name === x.name)
              return (
                <li key={key} data-known={x.known}>
                  <label>
                    <input
                      type="checkbox"
                      checked={picked.has(key)}
                      disabled={x.known || taken}
                      onChange={() =>
                        pick((old) => {
                          const next = new Set(old)
                          if (!next.delete(key)) next.add(key)
                          return next
                        })
                      }
                    />
                    <div>
                      <b>{x.name}</b>
                      <code>{x.place}</code>
                      <Keys keys={x.keys} />
                    </div>
                    <small title={x.file}>{x.known ? tr('serverKnown') : froms[x.from]}</small>
                  </label>
                </li>
              )
            })}
          </ul>
        )}
        {list?.failed.map((x) => (
          <p key={x} className="notice">
            <span>
              {tr('serverFile')} <code>{x}</code>
            </span>
          </p>
        ))}
        <footer className="modalFoot">
          <span className="grow" />
          <button className="primary" data-id="confirmServers" disabled={busy || !chosen.length}>
            {tr('serversTake')}
            {chosen.length > 0 && ' ' + chosen.length}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
type Pair = { id: number; key: string; value: string; old: boolean }
let count = 0
const pairsOf = (map: Record<string, string>, old: boolean): Pair[] =>
  Object.keys(map).map((key) => ({ id: ++count, key, value: map[key], old }))
function Form({
  name,
  plan,
  names,
  close,
  save
}: {
  name?: string
  plan?: ServerPlan
  names: string[]
  close: () => void
  save: (name: string, plan: ServerPlan) => Promise<boolean>
}) {
  const [called, call] = useState(name ?? '')
  const [kind, setKind] = useState<ServerPlan['kind']>(plan?.kind ?? 'program')
  const [command, setCommand] = useState(plan?.kind === 'program' ? plan.command : '')
  const [args, setArgs] = useState(plan?.kind === 'program' ? plan.args.join('\n') : '')
  const [url, setUrl] = useState(plan?.kind === 'url' ? plan.url : '')
  const [transport, setTransport] = useState(plan?.kind === 'url' ? plan.transport : 'http')
  const [pairs, setPairs] = useState(() =>
    plan ? pairsOf(plan.kind === 'program' ? plan.env : plan.headers, true) : []
  )
  const [busy, setBusy] = useState(false)
  const map = Object.fromEntries(pairs.filter((x) => x.key.trim()).map((x) => [x.key.trim(), x.value]))
  const next = serverPlan.safeParse(
    kind === 'program'
      ? { kind, command: command.trim(), args: args.split('\n').filter(Boolean), env: map }
      : { kind, url: url.trim(), transport, headers: map }
  )
  const known = called !== name && names.includes(called)
  const named = serverName.safeParse(called).success
  const change = (id: number, part: Partial<Pair>) =>
    setPairs((old) => old.map((x) => (x.id === id ? { ...x, ...part } : x)))
  return (
    <Modal title={name ?? tr('serverAdd')} close={close} busy={busy} wide id="serverForm">
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!next.success || !named || known) return
          setBusy(true)
          await save(called, next.data)
          setBusy(false)
        }}
      >
        <label className="field">
          {tr('serverName')}
          <input
            name="server"
            value={called}
            maxLength={64}
            spellCheck={false}
            aria-invalid={!!called && (!named || known)}
            onChange={(e) => call(e.target.value)}
          />
          <small>{tr(known ? 'serverKnown' : 'serverNameHelp')}</small>
        </label>
        <div className="segments" role="group" aria-label={tr('serverKind')}>
          {(['program', 'url'] as const).map((x) => (
            <button key={x} type="button" aria-pressed={kind === x} onClick={() => setKind(x)}>
              {tr(x === 'program' ? 'serverProgram' : 'serverAddress')}
            </button>
          ))}
        </div>
        {kind === 'program' ? (
          <>
            <label className="field">
              {tr('serverCommand')}
              <input
                name="command"
                className="mono"
                spellCheck={false}
                placeholder="npx"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
              />
            </label>
            <label className="field">
              {tr('args')}
              <textarea
                name="args"
                className="mono"
                rows={3}
                spellCheck={false}
                value={args}
                onChange={(e) => setArgs(e.target.value)}
              />
            </label>
          </>
        ) : (
          <div className="serverUrl">
            <label className="field">
              {tr('url')}
              <input
                name="address"
                className="mono"
                spellCheck={false}
                placeholder="https://"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            <label className="field">
              {tr('serverWay')}
              <select
                value={transport}
                onChange={(e) => setTransport(e.target.value === 'sse' ? 'sse' : 'http')}
              >
                <option value="http">HTTP</option>
                <option value="sse">SSE</option>
              </select>
            </label>
          </div>
        )}
        <fieldset className="serverPairs">
          <legend>{tr(kind === 'program' ? 'serverEnv' : 'serverHeaders')}</legend>
          {pairs.map((x) => (
            <div key={x.id}>
              <input
                className="mono"
                aria-label={tr('serverKey')}
                placeholder={kind === 'url' ? 'Authorization' : 'API_KEY'}
                value={x.key}
                spellCheck={false}
                onChange={(e) => change(x.id, { key: e.target.value, old: false })}
              />
              <input
                type="password"
                autoComplete="off"
                aria-label={tr('serverValue') + ' · ' + x.key}
                placeholder={x.old ? tr('serverKept') : tr('serverValue')}
                value={x.value}
                onChange={(e) => change(x.id, { value: e.target.value })}
              />
              <button
                type="button"
                className="iconButton"
                title={tr('dropMark') + ' · ' + x.key}
                onClick={() => setPairs((old) => old.filter((y) => y.id !== x.id))}
              >
                <X />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="quietButton"
            data-id="addPair"
            onClick={() => setPairs((old) => [...old, { id: ++count, key: '', value: '', old: false }])}
          >
            <Plus />
            {tr('add')}
          </button>
        </fieldset>
        <footer className="modalFoot">
          <small>
            <Cable />
            {tr('serverSealed')}
          </small>
          <span className="grow" />
          <button
            className="primary"
            data-id="saveServer"
            disabled={busy || !next.success || !named || known}
          >
            {tr(name ? 'save' : 'add')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
