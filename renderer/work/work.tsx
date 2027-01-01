import { useState, type ReactNode } from 'react'
import {
  Check,
  CircleCheck,
  Fingerprint,
  GitPullRequest,
  Inbox,
  Pencil,
  Plus,
  Scale,
  Send,
  Undo2
} from 'lucide-react'
import type { Request } from '../../shared/ipc'
import type { Run, Snapshot } from '../../shared/model'
import { providerName, tr } from '../i18n'
import { PolicyCheck } from '../playbooks/policy'
import { useInitialLoad } from '../shell/initialLoad'
import { toast } from '../shell/toast'
import { HandOver, Passed, ReceiveFile } from './handoff'
import { kindNames, kinds, Proof, type Evidence } from './proof'
import { Provenance } from './provenance'

const steps = ['open', 'review', 'done'] as const
const stepNames = { open: 'openWork', review: 'waitsApproval', done: 'done' } as const

/** One piece of work from the request to the approval, next to the conversation that does it. */
export function WorkPanel({
  sid,
  run,
  snapshot,
  openInbox
}: {
  sid: number
  run: Run
  snapshot: Snapshot
  openInbox: () => void
}) {
  // Hand-overs travel through the organization server, and only between people who may work with AI.
  const self = snapshot.org?.schema ? snapshot.org.self : undefined
  const sender = snapshot.org?.rights.includes('use') ? self : undefined
  const { data: item, setData: setItem, placeholder } = useInitialLoad(() => run('workItem', { sid }), sid)
  const [request, setRequest] = useState<string>()
  const [kind, setKind] = useState<Evidence['kind']>('testing')
  const [proof, setProof] = useState('')
  const [result, setResult] = useState('')
  const [link, setLink] = useState<string>()
  const [hand, handOver] = useState(false)
  const [passed, setPassed] = useState(0)
  const [busy, wait] = useState(false)
  if (!item) return placeholder
  async function change(action: Request<'reviseWork'>['action'], text?: string) {
    if (!item) return
    wait(true)
    const done = await run('reviseWork', { sid, revision: item.revision, action })
    if (done) {
      if (text) toast(tr(text), { kind: 'done' })
      const next = await run('workItem', { sid })
      if (next) setItem(next)
    }
    wait(false)
    return done
  }
  const editing = request !== undefined || !item.request
  const saveRequest = async () => {
    const text = (request ?? '').trim()
    if (!text || text === item.request) return setRequest(undefined)
    if (await change({ kind: 'describe', request: text, owner: item.owner })) setRequest(undefined)
  }
  const pulls = item.links.filter((x) => x.kind === 'pr')
  const missing = !item.request ? 'needRequest' : !item.evidence.length ? 'needEvidence' : ''
  const at = steps.indexOf(item.state)
  return (
    <section className="workPanel">
      <ol className="workSteps" aria-label={tr('status')}>
        {steps.map((step, i) => (
          <li key={step} data-state={i < at || item.state === 'done' ? 'past' : i === at ? 'now' : 'next'}>
            <i>{i < at || item.state === 'done' ? <Check /> : i + 1}</i>
            {tr(stepNames[step])}
          </li>
        ))}
      </ol>
      <section>
        <header>
          <h3>{tr('goalOf')}</h3>
          {!editing && item.state === 'open' && (
            <button className="iconButton" title={tr('edit')} onClick={() => setRequest(item.request)}>
              <Pencil />
            </button>
          )}
        </header>
        {editing && item.state === 'open' ? (
          <form
            className="workForm"
            onSubmit={(e) => {
              e.preventDefault()
              void saveRequest()
            }}
          >
            <textarea
              data-id="workRequest"
              rows={2}
              maxLength={4000}
              autoFocus={request !== undefined}
              placeholder={tr('goalHint')}
              aria-label={tr('goalOf')}
              value={request ?? ''}
              onChange={(e) => setRequest(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  void saveRequest()
                }
                if (e.key === 'Escape' && item.request) {
                  e.stopPropagation()
                  setRequest(undefined)
                }
              }}
            />
            <footer>
              {item.request && (
                <button type="button" onClick={() => setRequest(undefined)}>
                  {tr('cancelChoice')}
                </button>
              )}
              <button className="primary" disabled={busy || !request?.trim()}>
                {tr('save')}
              </button>
            </footer>
          </form>
        ) : (
          <p className="workGoal">{item.request}</p>
        )}
        <div className="workFacts">
          <span>{item.owner === 'local' ? tr('you') : item.owner}</span>
          <span>
            {providerName(item.agent)}
            {item.model && ' · ' + item.model}
          </span>
          {item.links.some((x) => x.kind === 'inbox') && (
            <button className="quietButton" data-id="openSource" onClick={openInbox}>
              <Inbox />
              {tr('source')}
            </button>
          )}
          {pulls.map((x) => (
            <span key={x.ref} className="clip" title={x.ref}>
              <GitPullRequest />
              {x.ref.replace(/^https:\/\/github\.com\//, '')}
            </span>
          ))}
          {item.state === 'open' &&
            (link === undefined ? (
              <button className="quietButton" onClick={() => setLink('')}>
                <Plus />
                GitHub PR
              </button>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  const ref = link.trim()
                  if (!ref || (await change({ kind: 'link', link: { kind: 'pr', ref } }))) setLink(undefined)
                }}
              >
                <input
                  autoFocus
                  placeholder="https://github.com/…/pull/12"
                  aria-label="GitHub PR"
                  maxLength={400}
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return
                    e.stopPropagation()
                    setLink(undefined)
                  }}
                />
              </form>
            ))}
        </div>
      </section>
      <section>
        <header>
          <h3>
            {tr('evidence')} <small>{item.evidence.length || ''}</small>
          </h3>
        </header>
        {item.evidence.map((x, i) => (
          <Proof key={i} item={x} />
        ))}
        {!item.evidence.length && item.state !== 'open' && <p className="quiet">{tr('nothing')}</p>}
        {item.state === 'open' && (
          <form
            className="workForm"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await change({ kind: 'evidence', item: { kind, value: proof } })) setProof('')
            }}
          >
            <div className="chips" role="radiogroup" aria-label={tr('evidence')}>
              {(Object.keys(kinds) as Evidence['kind'][]).map((key) => {
                const Icon = kinds[key]
                return (
                  <button
                    type="button"
                    role="radio"
                    key={key}
                    aria-checked={kind === key}
                    onClick={() => setKind(key)}
                  >
                    <Icon />
                    {tr(kindNames[key])}
                  </button>
                )
              })}
            </div>
            <textarea
              data-id="workText"
              rows={2}
              maxLength={4000}
              placeholder={tr({ testing: 'proofTesting', diff: 'proofDiff', capture: 'proofCapture' }[kind])}
              aria-label={tr('evidence')}
              value={proof}
              onChange={(e) => setProof(e.target.value)}
            />
            <footer>
              <button data-id="addEvidence" disabled={busy || !proof.trim()}>
                <Plus />
                {tr('addEvidence')}
              </button>
            </footer>
          </form>
        )}
      </section>
      <section>
        <header>
          <h3>{tr('resultOf')}</h3>
        </header>
        {item.state === 'open' ? (
          <form
            className="workForm"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await change({ kind: 'review', result }, 'sentForReview')) setResult('')
            }}
          >
            <textarea
              data-id="workResult"
              rows={3}
              maxLength={4000}
              placeholder={tr('resultHint')}
              aria-label={tr('resultOf')}
              value={result}
              onChange={(e) => setResult(e.target.value)}
            />
            <footer>
              <small className="grow">{missing && tr(missing)}</small>
              <button className="primary" data-id="submitWork" disabled={busy || !!missing || !result.trim()}>
                <Send />
                {tr('submitResult')}
              </button>
            </footer>
          </form>
        ) : (
          <>
            <p className="workGoal">{item.result}</p>
            {item.state === 'done' && (
              <p className="approvedBy">
                <CircleCheck />
                {tr('approvedBy').replace('{name}', item.approver === 'local' ? tr('you') : item.approver)}
              </p>
            )}
            <footer className="workDecide">
              <button disabled={busy} onClick={() => change({ kind: 'reopen' }, 'reopened')}>
                <Undo2 />
                {tr(item.state === 'review' ? 'returnWork' : 'reopenWork')}
              </button>
              {item.state === 'review' && (
                <button
                  data-id="approveWork"
                  className="primary"
                  disabled={busy}
                  onClick={() => change({ kind: 'approve' }, 'approvedWork')}
                >
                  <Check />
                  {tr('approve')}
                </button>
              )}
            </footer>
          </>
        )}
      </section>
      <section className="workHand">
        <button data-id="handOver" onClick={() => handOver(true)}>
          <Send />
          {tr('handOver')}
        </button>
        <ReceiveFile {...{ sid, run }} />
      </section>
      {self && <Passed key={passed} work={item.id} {...{ self, run }} />}
      <Drawer id="simulate" icon={<Scale />} title={tr('checkRulesTitle')}>
        <PolicyCheck {...{ sid, run, snapshot }} />
      </Drawer>
      <Drawer id="provenance" icon={<Fingerprint />} title={tr('provenanceTitle')}>
        <Provenance run={run} sid={sid} approved={item.state === 'done'} />
      </Drawer>
      {hand && (
        <HandOver
          {...{ sid, run }}
          self={sender}
          close={(sent) => {
            handOver(false)
            if (sent) setPassed(passed + 1)
          }}
        />
      )}
    </section>
  )
}
function Drawer({
  id,
  icon,
  title,
  children
}: {
  id: string
  icon: ReactNode
  title: string
  children: ReactNode
}) {
  return (
    <details className="drawer" data-id={id}>
      <summary>
        {icon}
        {title}
      </summary>
      {children}
    </details>
  )
}
