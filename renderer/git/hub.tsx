import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  ExternalLink,
  GitBranchPlus,
  GitPullRequest,
  GitPullRequestDraft,
  PanelLeftOpen,
  RefreshCw,
  ScanSearch,
  Search,
  TriangleAlert
} from 'lucide-react'
import { hubLists, type HubDetail, type HubItem, type HubList } from '../../shared/hub'
import type { Run, Snapshot } from '../../shared/model'
import type { Checkout } from '../../shared/worktree'
import { locale, tr } from '../i18n'
import { Markdown } from '../sessions/markdown'
import { keyLabel } from '../shell/tooltip'
import { ago } from '../sidebar/state'
import { listOf, readHub, useHub } from './hubStore'

const labels = { reviews: 'hubReviews', mine: 'hubMine', open: 'hubOpen', issues: 'hubIssues' } as const
const empty = {
  reviews: 'hubNoReviews',
  mine: 'hubNoMine',
  open: 'hubNoOpen',
  issues: 'hubNoIssues'
} as const
const troubles = {
  noRemote: 'hubNoRemote',
  noProgram: 'hubNoProgram',
  signedOut: 'hubSignedOut',
  off: 'hubOff',
  failed: 'hubFailed'
} as const
const signIn = 'gh auth login'
const program = 'cli.github.com'

/** The pull requests and issues of a repository, from the first look to the worktree. */
export function HubPage({
  snapshot,
  run,
  project,
  repos,
  collapsed,
  sidebarKey,
  showSidebar,
  close,
  change,
  startIssue,
  takePull
}: {
  snapshot: Snapshot
  run: Run
  project: number
  /** The main folder of every repository that could be shown instead. */
  repos: { checkout: Checkout; name: string }[]
  collapsed: boolean
  sidebarKey: string
  showSidebar: () => void
  close: () => void
  change: (project: number) => void
  startIssue: (issue: HubDetail) => void
  /** Opens the changes in a worktree. With words, they become the first request to read. */
  takePull: (pull: HubDetail, review: boolean) => Promise<void>
}) {
  useHub(project)
  const [list, setList] = useState<HubList>('reviews')
  const [query, setQuery] = useState('')
  const [chosen, choose] = useState<number>()
  const page = useRef<HTMLDivElement>(null)
  const rows = useRef<HTMLDivElement>(null)
  const entry = listOf(project, list)
  const answer = entry?.answer
  const kind = list === 'issues' ? 'issue' : 'pull'
  useEffect(() => page.current?.focus(), [])
  useEffect(() => choose(undefined), [project, kind])
  // The first list that has something is the one worth seeing, until the person picks one.
  const picked = useRef(false)
  const reviews = listOf(project, 'reviews')?.answer
  const mine = listOf(project, 'mine')?.answer
  useEffect(() => {
    if (!picked.current && reviews?.state === 'ok' && !reviews.items.length && mine?.items.length)
      setList('mine')
  }, [reviews, mine])
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (answer?.items ?? []).filter((x) => {
      const all = ['#' + x.number, x.title, x.author, x.head, ...x.labels].join(' ').toLowerCase()
      return words.every((w) => all.includes(w))
    })
  }, [answer, query])
  const now = Date.now()
  const pick = (next: HubList) => {
    picked.current = true
    setList(next)
  }
  function move(e: React.KeyboardEvent) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by || !shown.length) return
    e.preventDefault()
    const at = shown.findIndex((x) => x.number === chosen)
    const next = shown[Math.max(0, Math.min(shown.length - 1, at < 0 ? 0 : at + by))]
    choose(next.number)
    requestAnimationFrame(() =>
      rows.current?.querySelector<HTMLElement>(`[data-number="${next.number}"]`)?.focus()
    )
  }
  const root = snapshot.projects.find((x) => x.id === project)?.root ?? ''
  return (
    <>
      <header className="chatHeader">
        {collapsed && (
          <button
            className="iconButton"
            data-id="sidebar"
            data-keys={keyLabel(sidebarKey)}
            title={tr('showSidebar')}
            onClick={showSidebar}
          >
            <PanelLeftOpen />
          </button>
        )}
        <button className="iconButton" data-id="closeHub" title={tr('back')} onClick={close}>
          <ArrowLeft />
        </button>
        <div className="chatTitle">
          <strong>{tr('hub')}</strong>
          {repos.length > 1 ? (
            <select
              className="hubRepo"
              aria-label={tr('repository')}
              value={project}
              onChange={(e) => change(Number(e.target.value))}
            >
              {repos.map((x) => (
                <option key={x.checkout.project} value={x.checkout.project}>
                  {x.name}
                </option>
              ))}
            </select>
          ) : (
            <small className="clip" title={root}>
              {repos[0]?.name}
            </small>
          )}
        </div>
        <div className="chatTools">
          <button
            className="iconButton"
            data-id="refreshHub"
            title={tr('refresh')}
            aria-busy={!!entry?.loading}
            onClick={() => hubLists.forEach((x) => void readHub(project, x))}
          >
            {entry?.loading ? <i className="spinner" /> : <RefreshCw />}
          </button>
        </div>
      </header>
      <div
        className="hub"
        ref={page}
        tabIndex={-1}
        role="region"
        aria-label={tr('hub')}
        data-id="hub"
        data-chosen={chosen !== undefined}
      >
        <section className="hubList">
          <div className="hubBar">
            <div className="segments" role="tablist" aria-label={tr('hub')}>
              {hubLists.map((x) => {
                const n = listOf(project, x)?.answer
                return (
                  <button
                    key={x}
                    role="tab"
                    data-list={x}
                    aria-selected={list === x}
                    aria-pressed={list === x}
                    onClick={() => pick(x)}
                  >
                    {tr(labels[x])}
                    {n?.state === 'ok' && n.items.length > 0 && (
                      <b data-wanted={x === 'reviews'}>{n.items.length >= 50 ? '50+' : n.items.length}</b>
                    )}
                  </button>
                )
              })}
            </div>
            <label className="findBox">
              <Search />
              <input
                type="search"
                value={query}
                aria-label={tr('search')}
                placeholder={tr('hubFind')}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          <div ref={rows} className="hubRows" onKeyDown={move}>
            {!answer ? (
              <div className="skeletonLines" role="status" aria-label={tr('loading')}>
                <i />
                <i />
                <i />
              </div>
            ) : answer.state !== 'ok' ? (
              <div className="paneEmpty" role="status" data-state={answer.state}>
                <TriangleAlert />
                <p>{tr(troubles[answer.state])}</p>
                {answer.state === 'failed' && answer.detail && <small>{answer.detail}</small>}
                {answer.state === 'signedOut' && (
                  <button onClick={() => void run('copy', { code: signIn })}>
                    <code>{signIn}</code>
                    {tr('copy')}
                  </button>
                )}
                {answer.state === 'noProgram' && (
                  <button onClick={() => void run('link', { url: 'https://' + program })}>
                    <ExternalLink />
                    {program}
                  </button>
                )}
              </div>
            ) : !shown.length ? (
              <div className="paneEmpty" role="status">
                {query ? <Search /> : <CircleCheck />}
                <p>{tr(query ? 'noHits' : empty[list])}</p>
              </div>
            ) : (
              shown.map((x) => (
                <button
                  key={x.number}
                  className="hubRow"
                  data-number={x.number}
                  aria-pressed={x.number === chosen}
                  onClick={() => choose(x.number)}
                >
                  <Kind item={x} issue={kind === 'issue'} />
                  <span className="hubWords">
                    <b className="clip">{x.title}</b>
                    <small className="clip">
                      {[
                        '#' + x.number,
                        x.author,
                        x.head && x.base && `${x.head} → ${x.base}`,
                        x.updated && ago(x.updated, now, locale)
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  {x.labels.slice(0, 2).map((name) => (
                    <span className="hubLabel clip" key={name}>
                      {name}
                    </span>
                  ))}
                  <Condition item={x} />
                </button>
              ))
            )}
          </div>
        </section>
        {chosen !== undefined && (
          <Detail
            key={kind + chosen}
            {...{ run, project, kind, startIssue, takePull }}
            number={chosen}
            back={() => choose(undefined)}
          />
        )}
      </div>
    </>
  )
}
function Kind({ item, issue }: { item: HubItem; issue: boolean }) {
  if (issue) return <CircleDot data-pull="opened" />
  return item.draft ? (
    <GitPullRequestDraft data-pull="draft" aria-label={tr('draft')} />
  ) : (
    <GitPullRequest data-pull="opened" />
  )
}
/** What the reviewers and the checks say, with words for those who cannot tell the colors apart. */
function Condition({ item: { decision, checks } }: { item: HubItem }) {
  const Icon = checks === 'failed' ? CircleX : checks === 'running' ? CircleDashed : CircleCheck
  return (
    <>
      {decision && (
        <small className="hubDecision" data-decision={decision}>
          {tr(decision === 'approved' ? 'hubApproved' : 'hubChanges')}
        </small>
      )}
      {checks && (
        <span title={tr('checks') + ' · ' + tr(checks)} className="hubChecks">
          <Icon data-check={checks} aria-label={tr('checks') + ' · ' + tr(checks)} />
        </span>
      )}
    </>
  )
}
function Detail({
  run,
  project,
  kind,
  number,
  back,
  startIssue,
  takePull
}: {
  run: Run
  project: number
  kind: 'issue' | 'pull'
  number: number
  back: () => void
  startIssue: (issue: HubDetail) => void
  takePull: (pull: HubDetail, review: boolean) => Promise<void>
}) {
  const [item, setItem] = useState<HubDetail | null>()
  const [busy, setBusy] = useState('')
  const load = () => {
    setItem(undefined)
    void run('hubItem', { project, kind, number }).then((x) => setItem(x ?? null))
  }
  useEffect(load, [])
  async function take(review: boolean) {
    if (!item || busy) return
    setBusy(review ? 'review' : 'take')
    try {
      await takePull(item, review)
    } finally {
      setBusy('')
    }
  }
  return (
    <aside className="hubDetail" aria-label={'#' + number}>
      <button className="quietButton hubBack" onClick={back}>
        <ArrowLeft />
        {tr('back')}
      </button>
      {item === null ? (
        <div className="paneEmpty" role="alert">
          <TriangleAlert />
          <p>{tr('hubFailed')}</p>
          <button onClick={load}>{tr('refresh')}</button>
        </div>
      ) : !item ? (
        <div className="skeletonLines" role="status" aria-label={tr('loading')}>
          <i />
          <i />
          <i />
        </div>
      ) : (
        <>
          <h2>
            {item.title} <span>#{item.number}</span>
          </h2>
          <p className="hubMeta">
            {item.author}
            {kind === 'pull' && (
              <>
                <code>{item.head}</code> → <code>{item.base}</code>
                <span>
                  {item.files.toLocaleString(locale)} {tr('files')}
                </span>
                <span className="added">+{(item.additions ?? 0).toLocaleString(locale)}</span>
                <span className="removed">−{(item.deletions ?? 0).toLocaleString(locale)}</span>
              </>
            )}
          </p>
          <div className="hubActions">
            {kind === 'issue' ? (
              <button className="primary" data-id="startIssue" onClick={() => startIssue(item)}>
                <GitBranchPlus />
                {tr('hubStart')}
              </button>
            ) : (
              <>
                <button
                  className="primary"
                  data-id="reviewPull"
                  disabled={!!busy}
                  onClick={() => void take(true)}
                >
                  {busy === 'review' ? <i className="spinner" /> : <ScanSearch />}
                  {tr('hubReview')}
                </button>
                <button data-id="takePull" disabled={!!busy} onClick={() => void take(false)}>
                  {busy === 'take' ? <i className="spinner" /> : <GitBranchPlus />}
                  {tr('hubTake')}
                </button>
              </>
            )}
            <button data-id="openHub" onClick={() => void run('link', { url: item.url })}>
              <ExternalLink />
              {tr('openBrowser')}
            </button>
          </div>
          {kind === 'pull' && <p className="hubNote">{tr(item.fork ? 'hubFork' : 'hubTakeHelp')}</p>}
          <div className="hubBody">
            {item.body.trim() ? <Markdown text={item.body} /> : <p className="quiet">{tr('hubNoBody')}</p>}
          </div>
        </>
      )}
    </aside>
  )
}
/** What an issue looks like as a first request. The person reads it before it is sent. */
export const issueRequest = (x: HubDetail) =>
  [
    tr('hubIssueAsk').replace('{n}', String(x.number)),
    `#${x.number} ${x.title}\n${x.url}`,
    // Text of others may be long, and the end of it is rarely the point.
    x.body.trim().slice(0, 20000)
  ]
    .filter(Boolean)
    .join('\n\n')
export const reviewRequest = (x: HubDetail) =>
  tr('hubReviewAsk').replace('{n}', String(x.number)).replace('{title}', x.title).replace('{base}', x.base)
