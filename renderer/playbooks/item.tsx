import { useEffect, useState } from 'react'
import {
  CornerDownLeft,
  Download,
  GitCompare,
  History,
  Play,
  ThumbsDown,
  ThumbsUp,
  Trash2
} from 'lucide-react'
import type { DirectoryResult } from '../../shared/organization/directory'
import type { Release } from '../../core/playbooks/library'
import type { LibraryState } from '../../shared/playbooks/actions'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { verify } from '../shell/controls'
import { asPrompt, Content, kinds, Reach } from './content'
import type { Send } from './editor'

export const stateOf = (item: Release, active: boolean) =>
  item.state === 'stopped'
    ? { state: 'cancelled', text: 'stoppedNow' }
    : item.state === 'review'
      ? { state: 'review', text: 'waitsApproval' }
      : item.mode === 'blocked'
        ? { state: 'cancelled', text: 'blocked' }
        : active
          ? { state: 'done', text: 'inUseNow' }
          : item.mode === 'optional'
            ? undefined
            : { state: 'open', text: item.mode }

/** Everything about one item: what it says, what it can reach, its versions and who gets it. */
export function ItemView({
  item,
  versions,
  state,
  snapshot,
  run,
  send,
  insert,
  show,
  revise,
  close
}: {
  item: Release
  versions: Release[]
  state: LibraryState
  snapshot: Snapshot
  run: Run
  send: Send
  insert: (text: string) => void
  show: (digest: string) => void
  revise: () => void
  close: () => void
}) {
  const org = snapshot.org
  const hash = item.digest
  const mine = state.local.includes(hash)
  const active = state.active.includes(hash)
  const usable = item.eligible && item.mode !== 'blocked'
  const [compare, setCompare] = useState(false)
  const [input, setInput] = useState('')
  const [key, setKey] = useState('')
  const [output, setOutput] = useState('')
  const [busy, wait] = useState(false)
  const Icon = kinds[item.kind]
  const prior = versions.find((x) => x.version < item.version)
  const badge = stateOf(item, active)
  const manager = !mine && !!org?.rights.includes('publish')
  // The server refuses it as well: nobody approves what they proposed themselves.
  const own = item.author === org?.person
  async function act(command: Parameters<Send>[0]) {
    wait(true)
    const next = await send(command)
    wait(false)
    return next
  }
  async function use() {
    if (!active && !(await act({ action: 'enable', hash }))) return
    if (!(await act({ action: 'use', hash, input: '' }))) return
    insert(asPrompt(item))
  }
  return (
    <Modal title={item.name} close={close} busy={busy} wide id="itemView">
      <div className="dialogForm">
        <div className="shelfHead">
          <span className="settingIcon">
            <Icon />
          </span>
          <div className="grow">
            {item.description && <p>{item.description}</p>}
            <small>
              {[
                tr(item.kind),
                item.author === 'local' ? tr('you') : item.author,
                item.installs > 0 && tr('usedBy').replace('{n}', String(item.installs))
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          {badge && (
            <span className="stateTag" data-state={badge.state}>
              {tr(badge.text)}
            </span>
          )}
        </div>
        {versions.length > 1 && (
          <div className="versionLine">
            <History />
            <div className="segments" role="group" aria-label={tr('versions')}>
              {versions.slice(0, 6).map((x) => (
                <button key={x.digest} aria-pressed={x.digest === hash} onClick={() => show(x.digest)}>
                  v{x.version}
                </button>
              ))}
            </div>
            <span className="grow" />
            {prior && (
              <button className="quietButton" aria-pressed={compare} onClick={() => setCompare(!compare)}>
                <GitCompare />
                {tr('compareWith').replace('{n}', String(prior.version))}
              </button>
            )}
          </div>
        )}
        {compare && prior ? (
          <div className="compareItems">
            <section>
              <small>v{prior.version}</small>
              <Content item={prior} />
            </section>
            <section>
              <small>v{item.version}</small>
              <Content item={item} />
            </section>
          </div>
        ) : (
          <Content item={item} />
        )}
        <Reach item={item} />
        {item.kind === 'tool' && active && usable && (
          <form
            className="toolTry"
            onSubmit={async (e) => {
              e.preventDefault()
              const next = await act({ action: 'use', hash, input, key })
              setKey('')
              if (next) setOutput(next.output || tr('noOutput'))
            }}
          >
            <label className="field">
              {tr('tryTool')}
              <textarea
                className="mono"
                rows={2}
                value={input}
                placeholder={'{"name":"tool","arguments":{}}'}
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <div className="row">
              <input
                className="grow"
                type="password"
                autoComplete="off"
                value={key}
                placeholder={tr('key')}
                aria-label={tr('key')}
                onChange={(e) => setKey(e.target.value)}
              />
              <button disabled={busy}>
                {busy ? <i className="spinner" /> : <Play />}
                {tr('tryNow')}
              </button>
            </div>
            {output && <pre className="shelfText">{output}</pre>}
          </form>
        )}
        {manager && (
          <Publish
            key={hash}
            {...{ item, run, own, busy }}
            rights={org?.rights ?? []}
            send={act}
            close={close}
          />
        )}
        <footer className="modalFoot">
          {mine ? (
            <button
              className="iconButton"
              data-danger
              title={tr('forgetItem')}
              disabled={busy}
              onClick={async () => {
                const text = tr('forgetHelp').replace('{name}', item.name)
                if (!(await verify(text, true, tr('forgetItem'), tr('cancelChoice'), true))) return
                if (await act({ action: 'forget', hash })) close()
              }}
            >
              <Trash2 />
            </button>
          ) : (
            usable &&
            ([1, -1] as const).map((rating) => (
              <button
                key={rating}
                className="iconButton"
                title={tr(rating > 0 ? 'helped' : 'notHelped')}
                disabled={busy}
                onClick={async () => {
                  if (await act({ action: 'feedback', hash, rating }))
                    toast(tr('thanksRating'), { kind: 'done' })
                }}
              >
                {rating > 0 ? <ThumbsUp /> : <ThumbsDown />}
              </button>
            ))
          )}
          <button className="iconButton" title={tr('export')} onClick={() => act({ action: 'export', hash })}>
            <Download />
          </button>
          <span className="grow" />
          {(mine || org?.rights.includes('use')) && (
            <button onClick={revise} disabled={busy}>
              {tr('newVersion')}
            </button>
          )}
          {usable && item.state === 'published' && (
            <>
              <button
                data-id="toggleItem"
                className={!active && !['skill', 'playbook'].includes(item.kind) ? 'primary' : ''}
                disabled={busy || (active && item.mode === 'required')}
                onClick={() => act({ action: active ? 'disable' : 'enable', hash })}
              >
                {tr(active ? 'stopUsing' : 'startUsing')}
              </button>
              {(item.kind === 'skill' || item.kind === 'playbook') && (
                <button data-id="insertItem" className="primary" disabled={busy} onClick={use}>
                  <CornerDownLeft />
                  {tr('putInPrompt')}
                </button>
              )}
            </>
          )}
        </footer>
      </div>
    </Modal>
  )
}
const audiences = {
  all: 'everyone',
  department: 'department',
  accessRole: 'accessRole',
  person: 'choosePerson'
}
/** Approving, handing out and stopping are the same decision with different answers. */
export function Publish({
  item,
  own,
  rights,
  run,
  send,
  busy,
  close
}: {
  item: Release
  own: boolean
  rights: string[]
  run: Run
  send: Send
  busy: boolean
  close: () => void
}) {
  const [mode, setMode] = useState(item.mode)
  const [audience, setAudience] = useState(item.audience)
  const [target, setTarget] = useState(item.target)
  const [rollout, setRollout] = useState(item.rollout)
  const [people, setPeople] = useState<DirectoryResult>()
  useEffect(() => {
    if (!own) void run('directory', { command: { action: 'directory' } }).then(setPeople)
  }, [own])
  if (own) return <p className="footnote">{tr('othersApprove')}</p>
  const unitName = (path: string[]) =>
    path.map((id) => people?.departments.find((x) => x.id === id)?.name ?? '').join(' / ')
  const options =
    audience === 'department'
      ? (people?.departments ?? []).map((x) => ({ id: x.id, name: unitName(x.path) }))
      : audience === 'person'
        ? (people?.people ?? []).filter((x) => !x.revoked).map((x) => ({ id: x.id, name: x.person }))
        : (people?.roles ?? []).map((x) => ({ id: x.id, name: x.name || tr(x.id) }))
  const send1 = async (stop: boolean) => {
    const done = await send({
      action: 'publish',
      hash: item.digest,
      mode,
      audience,
      target: audience === 'all' ? '' : target,
      rollout,
      stop
    })
    if (!done) return
    toast(tr(stop ? 'stoppedNow' : 'handedOut'), { kind: 'done' })
    close()
  }
  return (
    <section className="publishBox" data-id="publishBox">
      <h3>{tr(item.state === 'review' ? 'approveAndGive' : 'howGiven')}</h3>
      <div className="field">
        {tr('howStrong')}
        <div className="segments" role="group" aria-label={tr('howStrong')}>
          {(['optional', 'recommended', 'required', 'blocked'] as const).map((x) => (
            <button key={x} aria-pressed={mode === x} onClick={() => setMode(x)}>
              {tr(x)}
            </button>
          ))}
        </div>
      </div>
      <div className="formPair">
        <label className="field">
          {tr('whoGets')}
          <select
            value={audience}
            onChange={(e) => {
              setAudience(e.target.value as Release['audience'])
              setTarget('')
            }}
          >
            {Object.entries(audiences)
              .filter(([key]) => key === 'department' || rights.includes('publish'))
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {tr(label)}
                </option>
              ))}
          </select>
        </label>
        {audience !== 'all' && (
          <label className="field">
            {tr(audiences[audience])}
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">{tr(people ? 'unset' : 'loading')}</option>
              {options.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span className="row">
            <span className="grow">{tr('howMany')}</span>
            <output>{rollout}%</output>
          </span>
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            value={rollout}
            style={{ '--at': ((rollout - 5) / 95) * 100 + '%' } as React.CSSProperties}
            onChange={(e) => setRollout(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="row">
        <span className="grow" />
        {item.state !== 'stopped' && (
          <button className="dangerText" disabled={busy} onClick={() => send1(true)}>
            {tr(item.state === 'review' ? 'declineItem' : 'stopGiving')}
          </button>
        )}
        <button
          className="primary"
          data-id="publishItem"
          disabled={busy || (audience !== 'all' && !target)}
          onClick={() => send1(false)}
        >
          {tr(item.state === 'review' ? 'deploy' : 'saveGiving')}
        </button>
      </div>
    </section>
  )
}
