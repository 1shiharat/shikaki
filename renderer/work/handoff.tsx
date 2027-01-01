import { useEffect, useState, type ReactNode } from 'react'
import {
  Check,
  ChevronRight,
  CornerDownLeft,
  FileDown,
  FileUp,
  MessageSquareQuote,
  Send,
  Sparkles,
  X
} from 'lucide-react'
import { packet, type Packet, type SharedWork } from '../../core/work/handoff'
import type { Run } from '../../shared/model'
import type { DirectoryResult } from '../../shared/organization/directory'
import type { Request } from '../../shared/ipc'
import { fmt, locale, tr } from '../i18n'
import { Fold } from '../settings/parts'
import { Modal } from '../shell/modal'
import { useNow } from '../shell/useNow'
import { ago } from '../sidebar/state'
import { toast } from '../shell/toast'
import { useDirectory, useRead } from '../organization/data'
import { Face } from '../organization/figures'
import { kindNames, Proof, type Evidence } from './proof'

type People = DirectoryResult['people']
const details = ['progress', 'decisions', 'unresolved', 'files'] as const
/** What arrives in the composer: readable, and still only a draft. */
export const describe = (p: Packet) =>
  [
    p.goal,
    ...details.filter((key) => p[key]).map((key) => tr(key) + '\n' + p[key]),
    ...(p.evidence ? [tr('evidence') + '\n' + p.evidence.map((x) => '- ' + x.value).join('\n')] : [])
  ]
    .join('\n\n')
    .slice(0, 24000)
const states = {
  pending: 'waitsPickup',
  open: 'doingNow',
  review: 'waitsApproval',
  done: 'done',
  cancelled: 'closed'
} as const

/** Passes a piece of work on. Everything that leaves this computer is written in the window first. */
export function HandOver({
  sid,
  run,
  self,
  close
}: {
  sid: number
  run: Run
  self?: string
  close: (sent?: boolean) => void
}) {
  const [people, setPeople] = useState<People>()
  const [work, setWork] = useState('')
  const [values, set] = useState({
    goal: '',
    progress: '',
    decisions: '',
    unresolved: '',
    files: '',
    agent: ''
  })
  const [checks, setChecks] = useState<(Evidence & { off?: boolean })[]>([])
  const [to, setTo] = useState('')
  const [approver, setApprover] = useState(self ?? '')
  const [busy, wait] = useState(false)
  const [writes, setWrites] = useState(false)
  const [writing, startWriting] = useState(false)
  useEffect(() => {
    let gone = false
    void run('workItem', { sid }).then((item) => {
      if (gone || !item) return
      setWork(item.id)
      set((old) => ({ ...old, goal: old.goal || item.request, agent: item.agent }))
      setChecks(item.evidence.slice(-20))
    })
    void run('brief', { sid, write: false }).then((facts) => {
      if (gone || !facts) return
      setWrites(facts.writes)
      set((old) => ({ ...old, files: old.files || facts.files }))
    })
    if (self)
      void run('directory', { command: { action: 'directory' } }).then((x) => {
        if (gone) return
        // Someone who only reads could never pick the work up or approve it.
        const works = (role: string) =>
          x?.roles.find((r) => r.id === role)?.rights.includes('use') ?? !['viewer', 'auditor'].includes(role)
        setPeople(x?.people.filter((p) => !p.revoked && works(p.access)) ?? [])
      })
    return () => {
      gone = true
    }
  }, [])
  const write = (key: keyof typeof values, value: string) => set((old) => ({ ...old, [key]: value }))
  const value = () => {
    const evidence = checks.filter((x) => !x.off).map(({ kind, value }) => ({ kind, value }))
    return packet.parse({
      version: 1,
      work,
      id: crypto.randomUUID(),
      from: self || 'local',
      ...values,
      ...(evidence.length && { evidence })
    })
  }
  /** The AI of this conversation fills what is still empty. Words the person wrote stay. */
  async function summarize() {
    startWriting(true)
    const made = await run('brief', { sid, write: true })
    startWriting(false)
    if (!made) return
    set((old) => ({
      ...old,
      progress: old.progress.trim() || made.progress,
      decisions: old.decisions.trim() || made.decisions,
      unresolved: old.unresolved.trim() || made.unresolved
    }))
  }
  async function quote() {
    const state = await run('state')
    const last = state?.messages.filter((x) => x.role === 'assistant' || x.role === state.t?.provider).at(-1)
    if (last) write('progress', last.body.slice(0, 4000))
  }
  function save() {
    const link = document.createElement('a')
    link.download = 'handoff.json'
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(value(), null, 2)], { type: 'application/json' })
    )
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <Modal title={tr('handOver')} close={() => close()} busy={busy} wide id="handOverDialog">
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          const item = value()
          const done = await run('exchange', {
            command: { action: 'offer', id: item.id, packet: item, to, approver }
          })
          wait(false)
          if (!done) return
          toast(tr('handedOver'), { kind: 'done' })
          close(true)
        }}
      >
        {self && (
          <div className="formPair">
            <label className="field">
              {tr('handTo')}
              <select autoFocus required value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">{people ? tr('choosePerson') : tr('loading')}</option>
                {people
                  ?.filter((x) => x.id !== self)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.person}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              {tr('whoApproves')}
              <select value={approver} onChange={(e) => setApprover(e.target.value)}>
                {people?.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.person}
                    {x.id === self ? ' · ' + tr('you') : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <label className="field">
          {tr('goalOf')}
          <textarea
            name="goal"
            required
            rows={2}
            maxLength={4000}
            value={values.goal}
            onChange={(e) => write('goal', e.target.value)}
          />
        </label>
        <div className="field">
          <span className="row">
            <label htmlFor="handProgress" className="grow">
              {tr('progress')}
            </label>
            {writes ? (
              <button
                type="button"
                className="quietButton"
                data-id="briefHandoff"
                disabled={writing || details.slice(0, 3).every((key) => values[key].trim())}
                onClick={summarize}
              >
                {writing ? <i className="spinner" /> : <Sparkles />}
                {tr(writing ? 'doWriting' : 'briefHandoff')}
              </button>
            ) : (
              <button type="button" className="quietButton" onClick={quote}>
                <MessageSquareQuote />
                {tr('quoteLast')}
              </button>
            )}
          </span>
          <textarea
            id="handProgress"
            rows={3}
            data-writing={writing && !values.progress.trim()}
            maxLength={4000}
            value={values.progress}
            onChange={(e) => write('progress', e.target.value)}
          />
        </div>
        <div className="formPair">
          {(['decisions', 'unresolved'] as const).map((key) => (
            <label className="field" key={key}>
              {tr(key)}
              <textarea
                rows={2}
                maxLength={4000}
                data-writing={writing && !values[key].trim()}
                value={values[key]}
                onChange={(e) => write(key, e.target.value)}
              />
            </label>
          ))}
        </div>
        <label className="field">
          {tr('files')}
          <textarea
            className="mono"
            rows={Math.min(5, Math.max(1, values.files.split('\n').length))}
            maxLength={4000}
            placeholder="src/…"
            value={values.files}
            onChange={(e) => write('files', e.target.value)}
          />
        </label>
        {!!checks.length && (
          <div className="field" role="group" aria-label={tr('evidence')}>
            <span>{tr('evidence')}</span>
            <div className="handProofs">
              {checks.map((x, i) => (
                <Proof key={i} item={x} off={x.off}>
                  <input
                    type="checkbox"
                    aria-label={x.value}
                    checked={!x.off}
                    onChange={() =>
                      setChecks((old) => old.map((one, at) => (at === i ? { ...one, off: !one.off } : one)))
                    }
                  />
                </Proof>
              ))}
            </div>
          </div>
        )}
        <footer className="modalFoot">
          <small className="grow">{tr(self ? 'handOverSends' : 'handOverFile')}</small>
          <button type="button" disabled={!work || !values.goal.trim()} onClick={save}>
            <FileDown />
            {tr('export')}
          </button>
          {self && (
            <button className="primary" disabled={!work || !to || !values.goal.trim() || busy}>
              {busy ? <i className="spinner" /> : <Send />}
              {tr('handOverNow')}
            </button>
          )}
        </footer>
      </form>
    </Modal>
  )
}
/** What became of the pieces of this work that were passed on. */
export function Passed({ work, self, run }: { work: string; self: string; run: Run }) {
  const { data, reload } = useRead(() => run('exchange', { command: { action: 'exchange' } }), work)
  const mine = (data ?? []).filter(
    (x) => x.packet.work === work && x.from === self && x.state !== 'cancelled'
  )
  const directory = useDirectory(run, mine.length > 0)
  if (!mine.length || !directory.data) return null
  const { people } = directory.data
  return (
    <div className="passed">
      {mine
        .sort((a, b) => b.sent - a.sent)
        .map((item) => (
          <HandoffCard
            key={item.id + item.revision}
            sent
            {...{ item, self, run }}
            name={(id) => people.find((x) => x.id === id)?.person ?? ''}
            changed={reload}
          />
        ))}
    </div>
  )
}
/** Accepts work that arrived as a file, for people outside an organization. */
export function ReceiveFile({ sid, run }: { sid: number; run: Run }) {
  return (
    <label className="fileButton">
      <FileUp />
      {tr('receiveFile')}
      <input
        type="file"
        accept="application/json,.json"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          try {
            const item = packet.parse(JSON.parse(await file.text()))
            if (await run('transfer', { sid, packet: item, draft: describe(item) }))
              toast(tr('tookOver'), { kind: 'done' })
          } catch {
            toast(tr('invalid'), { kind: 'error' })
          }
        }}
      />
    </label>
  )
}
export function HandoffCard({
  item,
  self,
  sid,
  run,
  name,
  changed,
  leave,
  extra,
  sent
}: {
  item: SharedWork
  /** Seen from the person who passed it on, next to the work itself. */
  sent?: boolean
  self: string
  /** The conversation whose folder receives the work. */
  sid?: number
  run: Run
  name: (id: string) => string
  changed: () => void
  /** Shows the conversation that was opened for accepted work. */
  leave?: () => void
  extra?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [busy, wait] = useState(false)
  const { id, revision, state, packet: p, from, to, approver } = item
  const now = useNow(60000)
  async function submit(command: Request<'exchange'>['command'], text: string) {
    wait(true)
    const reply = await run('exchange', { command })
    if (reply) {
      const moved =
        command.action === 'accept' &&
        sid &&
        (await run('transfer', { sid, packet: reply[0].packet, draft: describe(reply[0].packet) }))
      toast(tr(text), { kind: 'done' })
      changed()
      if (moved) leave?.()
    }
    wait(false)
  }
  const mine = (state === 'pending' && to === self) || (state === 'review' && approver === self)
  return (
    <article className="handoffCard" data-mine={mine} data-state={state}>
      <header>
        <Face name={name(sent ? to : from) || '?'} />
        <button className="personText" aria-expanded={open} onClick={() => setOpen(!open)}>
          <b className="clip">{sent ? name(to) : p.goal}</b>
          <small className="clip">
            {sent
              ? ago(item.accepted ? item.accepted * 1000 : item.sent * 1000, now, locale)
              : `${name(from)} → ${name(to)} · ${fmt(item.sent * 1000)}`}
          </small>
        </button>
        <span className="stateTag" data-state={state}>
          {tr(states[state])}
        </span>
        <button
          className="iconButton"
          title={tr(open ? 'showLess' : 'details')}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight className="chevron" data-open={open} />
        </button>
      </header>
      <Fold open={open}>
        <dl className="packet">
          {details
            .filter((key) => p[key])
            .map((key) => (
              <div key={key}>
                <dt>{tr(key)}</dt>
                <dd className={key === 'files' ? 'mono' : ''}>{p[key]}</dd>
              </div>
            ))}
          {item.result && (
            <div>
              <dt>{tr('resultOf')}</dt>
              <dd>{item.result}</dd>
            </div>
          )}
          {(item.evidence.length ? item.evidence : (p.evidence ?? [])).map((x, i) => (
            <div key={i}>
              <dt>{tr(kindNames[x.kind])}</dt>
              <dd className="mono">{x.value}</dd>
            </div>
          ))}
          <div>
            <dt>{tr('whoApproves')}</dt>
            <dd>{name(approver)}</dd>
          </div>
        </dl>
      </Fold>
      {(mine || extra || (state === 'pending' && item.owner === self)) && (
        <footer>
          {extra}
          {state === 'pending' && to === self && (
            <>
              {!sid && <small className="grow">{tr('needsFolder')}</small>}
              <button
                className="primary"
                data-id="acceptHandoff"
                disabled={busy || !sid}
                onClick={() => submit({ action: 'accept', id, revision }, 'tookOver')}
              >
                {busy ? <i className="spinner" /> : <CornerDownLeft />}
                {tr('takeOver')}
              </button>
            </>
          )}
          {state === 'pending' && to !== self && item.owner === self && (
            <button
              className="quietButton"
              disabled={busy}
              onClick={() => submit({ action: 'cancel', id, revision }, 'takenBack')}
            >
              <X />
              {tr('cancelTransfer')}
            </button>
          )}
          {state === 'review' && approver === self && (
            <>
              <button
                disabled={busy}
                onClick={() => submit({ action: 'decide', id, revision, approved: false }, 'sentBack')}
              >
                {tr('returnWork')}
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => submit({ action: 'decide', id, revision, approved: true }, 'approvedWork')}
              >
                <Check />
                {tr('approve')}
              </button>
            </>
          )}
        </footer>
      )}
    </article>
  )
}
