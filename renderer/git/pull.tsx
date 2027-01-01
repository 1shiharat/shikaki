import { useEffect, useRef, useState } from 'react'
import {
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  Ellipsis,
  ScrollText,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  RefreshCw
} from 'lucide-react'
import type { Run } from '../../shared/model'
import type { Payload, Reply } from '../../shared/ipc'
import type { Review } from '../../shared/review'
import { checkState, type Origin } from '../../shared/hub'
import { statusLabel, tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { Markdown } from '../sessions/markdown'
import { Patch } from './patch'
import { Pending, Talk, useNotes } from './talk'
import { AskWords } from './words'

export type Pull = Reply<'pr'>
const verbs = {
  merge: 'pullMerge',
  ready: 'pullReady',
  close: 'pullClose',
  reopen: 'pullReopen',
  rerun: 'pullRerun'
}
const methods = { squash: 'mergeSquash', merge: 'mergeCommit', rebase: 'mergeRebase' }
export function pullState(pr: Pull) {
  if (pr.state === 'MERGED') return 'merged'
  if (pr.state === 'CLOSED') return 'closed'
  if (pr.isDraft) return 'draft'
  const checks = (pr.statusCheckRollup || []).map(checkState)
  return checks.includes('failed') ? 'failed' : checks.includes('running') ? 'running' : 'opened'
}
export function PullMark({ pr }: { pr: Pull }) {
  const state = pullState(pr)
  const Icon =
    state === 'merged'
      ? GitMerge
      : state === 'closed'
        ? GitPullRequestClosed
        : state === 'draft'
          ? GitPullRequestDraft
          : GitPullRequest
  return <Icon data-pull={state} aria-label={tr(state)} />
}
export function PullPane({
  sid,
  shown,
  run,
  annotate,
  openFile,
  update,
  began
}: {
  sid: number
  shown: boolean
  /** The issue this branch works on. Merging the pull request then closes it. */
  began?: Origin
  run: Run
  annotate: (text: string) => void
  openFile: (file: string, line?: number) => void
  update: (pr?: Pull) => void
}) {
  const [pr, setPr] = useState<Pull | null>()
  const [info, setInfo] = useState<Review>()
  const [diff, setDiff] = useState('')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState('')
  const [method, setMethod] = useState<NonNullable<Payload<'changePR'>['method']>>('squash')
  const [base, setBase] = useState('')
  const seq = useRef(0)
  const form = useRef<HTMLFormElement>(null)
  const [notes, setNotes] = useNotes(sid, pr?.number)
  /** Counts what was sent from here, so that the talk is read again. */
  const [round, again] = useState(0)
  async function load() {
    const n = ++seq.current
    const [value, review] = await Promise.all([
      // No pull request for this branch is the ordinary state, not an error to announce.
      window.shikaki.call('pr', { sid }).catch(() => null),
      window.shikaki.call('changes', { sid }).catch(() => undefined)
    ])
    if (n !== seq.current) return
    setPr(value)
    update(value || undefined)
    setInfo(review)
    if (review)
      setBase(
        (old) => old || ['main', 'master'].find((x) => review.branches.includes(x)) || review.branches[0]
      )
    if (!value?.number) return setDiff('')
    const text = await window.shikaki.call('prDiff', { sid, number: value.number }).catch(() => '')
    if (n === seq.current) setDiff(text)
  }
  const latest = useRef(load)
  latest.current = load
  useEffect(() => {
    if (shown) void latest.current()
  }, [sid, shown])
  const waiting = !!pr?.statusCheckRollup?.some((x) => checkState(x) === 'running')
  useEffect(() => {
    if (!shown || !waiting) return
    const timer = setInterval(() => {
      if (!document.hidden) void latest.current()
    }, 20000)
    return () => clearInterval(timer)
  }, [shown, waiting])
  async function act(action: Payload<'changePR'>['action']) {
    if (!pr?.number || busy) return
    if (action !== 'rerun' && !(await verify(tr(verbs[action]) + ' · #' + pr.number + '\n' + pr.title)))
      return
    setBusy(action)
    try {
      await run('changePR', { sid, number: pr.number, action, method, head: pr.headRefOid })
      await latest.current()
    } finally {
      setBusy('')
    }
  }
  if (pr === undefined)
    return (
      <section className="blankPane" hidden={!shown} role="status">
        <p>{tr('loading')}</p>
      </section>
    )
  if (!pr)
    return (
      <section className="pullPane" hidden={!shown}>
        <div className="paneBar">
          <b className="grow">{tr('pullRequest')}</b>
          <button title={tr('refresh')} onClick={load}>
            <RefreshCw />
          </button>
        </div>
        <form
          className="pullForm"
          ref={form}
          onSubmit={async (e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            if (!info || !(await verify(tr('publishPR') + '\n' + info.branch + ' → ' + base))) return
            setBusy('create')
            try {
              // The branch has to exist on the remote before a pull request can point at it.
              if (
                (!info.upstream || info.ahead) &&
                (await run('sync', { sid, action: 'push' })) === undefined
              )
                return
              const url = await run('openPR', {
                sid,
                base,
                title: String(f.get('title')),
                body: String(f.get('body')),
                draft: f.has('draft')
              })
              if (url) await latest.current()
            } finally {
              setBusy('')
            }
          }}
        >
          <p>{tr('noPull')}</p>
          {info && (
            <label className="field">
              <span>{info.branch} →</span>
              <select aria-label={tr('compare')} value={base} onChange={(e) => setBase(e.target.value)}>
                {info.branches
                  .filter((x) => x !== info.branch)
                  .map((x) => (
                    <option key={x}>{x}</option>
                  ))}
              </select>
            </label>
          )}
          <AskWords
            {...{ sid, run }}
            title={tr('writePull')}
            label={tr('writePull')}
            disabled={!info || !base || base === info.branch}
            about={() => ({ kind: 'pull', base })}
            done={(words) => {
              const title = form.current?.elements.namedItem('title'),
                body = form.current?.elements.namedItem('body')
              if (!(title instanceof HTMLInputElement) || !(body instanceof HTMLTextAreaElement)) return
              title.value = words.title
              // The line that closes the issue has a meaning of its own.
              const closes = began?.kind === 'issue' ? '\n\nCloses #' + began.number : ''
              body.value = (words.body + (words.body.includes('Closes #') ? '' : closes)).slice(0, 20000)
            }}
          />
          <input
            name="title"
            required
            maxLength={200}
            aria-label={tr('title')}
            placeholder={tr('title')}
            defaultValue={info?.history[0]?.split('\t').slice(1).join('\t')}
            key={info?.history[0]}
          />
          <textarea
            name="body"
            rows={6}
            maxLength={20000}
            aria-label={tr('content')}
            placeholder={tr('description')}
            defaultValue={began?.kind === 'issue' ? '\n\nCloses #' + began.number : undefined}
          />
          <label className="checkField">
            <input name="draft" type="checkbox" />
            {tr('draft')}
          </label>
          <button
            className="primary"
            data-id="openPR"
            disabled={!info?.remote || !base || base === info.branch || !!busy}
          >
            <GitPullRequest />
            {tr(busy ? 'loading' : 'publishPR')}
          </button>
        </form>
      </section>
    )
  const checks = pr.statusCheckRollup || []
  const failed = checks.filter((x) => checkState(x) === 'failed').length
  const open = pr.state === 'OPEN'
  const blocked =
    pr.mergeable === 'CONFLICTING'
      ? 'conflict'
      : pr.reviewDecision === 'CHANGES_REQUESTED'
        ? 'changesRequested'
        : pr.reviewDecision === 'REVIEW_REQUIRED'
          ? 'reviewRequired'
          : failed
            ? 'checksFailed'
            : ''
  return (
    <section className="pullPane" hidden={!shown}>
      <div className="paneBar">
        <PullMark pr={pr} />
        <b className="clip grow" title={pr.title}>
          #{pr.number} {pr.title}
        </b>
        <button title={tr('openBrowser')} onClick={() => run('link', { url: pr.url })}>
          <ExternalLink />
        </button>
        <button title={tr('refresh')} onClick={load}>
          <RefreshCw />
        </button>
        <button
          title={tr('actions')}
          data-id="pullMenu"
          onClick={(e) =>
            openMenu(e, [
              { label: tr('copy') + ' URL', run: () => void run('copy', { code: pr.url }) },
              '-',
              open && { label: tr(verbs.close), id: 'closePull', danger: true, run: () => void act('close') },
              pr.state === 'CLOSED' && { label: tr(verbs.reopen), run: () => void act('reopen') }
            ])
          }
        >
          <Ellipsis />
        </button>
      </div>
      <div className="paneScroll">
        <div className="pullSummary">
          <span className="pill" data-pull={pullState(pr)}>
            {tr(pullState(pr))}
          </span>
          <small className="clip">
            {pr.author?.login} · {pr.headRefName} → {pr.baseRefName}
          </small>
          <small>
            <span className="added">+{pr.additions || 0}</span>{' '}
            <span className="removed">−{pr.deletions || 0}</span> · {tr('files')} {pr.changedFiles || 0}
          </small>
        </div>
        {open && (
          <div className="mergeBox">
            {blocked && <p role="status">{tr(blocked)}</p>}
            {pr.isDraft ? (
              <button className="primary" data-id="readyPull" disabled={!!busy} onClick={() => act('ready')}>
                {tr(verbs.ready)}
              </button>
            ) : (
              <>
                <select
                  aria-label={tr('mergeMethod')}
                  value={method}
                  onChange={(e) => setMethod(e.target.value as typeof method)}
                >
                  {(['squash', 'merge', 'rebase'] as const).map((x) => (
                    <option key={x} value={x}>
                      {tr(methods[x])}
                    </option>
                  ))}
                </select>
                <button
                  className="primary"
                  data-id="mergePull"
                  disabled={!!busy || pr.mergeable === 'CONFLICTING'}
                  onClick={() => act('merge')}
                >
                  <GitMerge />
                  {tr(busy === 'merge' ? 'loading' : verbs.merge)}
                </button>
              </>
            )}
          </div>
        )}
        <details open={failed > 0 || waiting}>
          <summary>
            <ChevronRight className="chevron" />
            {tr('checks')} {checks.length - failed}/{checks.length}
          </summary>
          {checks.map((x, i) => {
            const state = checkState(x)
            const Icon = state === 'passed' ? CircleCheck : state === 'failed' ? CircleX : CircleDashed
            return (
              <CheckRow key={i} {...{ sid, run, annotate }} check={x} failed={state === 'failed'}>
                <Icon data-check={state} />
                <span className="clip grow">
                  {[x.workflowName, x.name || x.context].filter(Boolean).join(' / ')}
                </span>
                <small>{statusLabel(x.conclusion || x.state || x.status || 'unknown')}</small>
                {x.detailsUrl && (
                  <button title={tr('openBrowser')} onClick={() => run('link', { url: x.detailsUrl! })}>
                    <ExternalLink />
                  </button>
                )}
              </CheckRow>
            )
          })}
          {failed > 0 && (
            <button data-id="rerunChecks" disabled={!!busy} onClick={() => act('rerun')}>
              <RefreshCw />
              {tr(busy === 'rerun' ? 'loading' : verbs.rerun)}
            </button>
          )}
        </details>
        {pr.body && (
          <details open>
            <summary>
              <ChevronRight className="chevron" />
              {tr('description')}
            </summary>
            <div className="rendered">
              <Markdown text={pr.body} />
            </div>
          </details>
        )}
        {!!pr.number && !!pr.headRefOid && (
          <Talk
            key={pr.number + ':' + round}
            {...{ sid, run, annotate, openFile, shown }}
            number={pr.number}
            head={pr.headRefOid}
          />
        )}
        <div className="commentBox">
          <textarea
            data-id="prComment"
            rows={2}
            maxLength={20000}
            aria-label={tr('commentPR')}
            placeholder={tr('commentPR')}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <button
            data-id="postReview"
            disabled={!comment.trim()}
            onClick={async () => {
              if (
                pr.number &&
                (await verify(tr('commentPR') + ' · #' + pr.number + '\n' + pr.url)) &&
                (await run('reviewPR', { sid, number: pr.number, body: comment })) !== undefined
              ) {
                setComment('')
                again((n) => n + 1)
              }
            }}
          >
            {tr('commentPR')}
          </button>
        </div>
        {!!pr.number && !!pr.headRefOid && (
          <Pending
            {...{ sid, run, notes }}
            number={pr.number}
            head={pr.headRefOid}
            url={pr.url}
            change={setNotes}
            sent={() => again((n) => n + 1)}
          />
        )}
        {diff && (
          <div className="pullDiff">
            <Patch
              text={diff}
              name=""
              reverse={false}
              annotate={annotate}
              remarks={notes}
              // Without the commit it is about, a note could not be sent.
              remark={pr.headRefOid ? (note) => setNotes([...notes, note].slice(0, 100)) : undefined}
            />
          </div>
        )}
      </div>
    </section>
  )
}

type Check = NonNullable<Pull['statusCheckRollup']>[number]
/** One check. What a failed one wrote can be read here, and handed to the agent. */
function CheckRow({
  sid,
  run,
  annotate,
  check,
  failed,
  children
}: {
  sid: number
  run: Run
  annotate: (text: string) => void
  check: Check
  failed: boolean
  children: React.ReactNode
}) {
  const [log, setLog] = useState<Reply<'failedLog'> | 'busy'>()
  const name = [check.workflowName, check.name || check.context].filter(Boolean).join(' / ')
  // Only what ran as an action keeps a record that can be read from here.
  const url =
    failed && /\/actions\/runs\/\d+\/job\/\d+$/.test(check.detailsUrl ?? '') ? check.detailsUrl! : ''
  return (
    <>
      <div className="checkRow">
        {children}
        {url && (
          <button
            data-id="readLog"
            title={tr('readLog')}
            aria-expanded={!!log}
            disabled={log === 'busy'}
            onClick={async () => {
              if (log) return setLog(undefined)
              setLog('busy')
              setLog(await run('failedLog', { sid, url }))
            }}
          >
            {log === 'busy' ? <i className="spinner" /> : <ScrollText />}
          </button>
        )}
      </div>
      {log && log !== 'busy' && (
        <div className="checkLog">
          <pre ref={(x) => void (x && (x.scrollTop = x.scrollHeight))}>{log.text || tr('logEmpty')}</pre>
          {log.text && (
            <button
              data-id="logToAI"
              onClick={() =>
                annotate(
                  tr('logAsk').replace('{name}', () => name) + '\n\n```\n' + log.text.slice(-8000) + '\n```'
                )
              }
            >
              {tr('talkToAI')}
            </button>
          )}
        </div>
      )}
    </>
  )
}
