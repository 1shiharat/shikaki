import { useEffect, useRef, useState } from 'react'
import { CheckCheck, ChevronRight, FileCode, MessageSquareReply, RotateCcw, Send, Trash2 } from 'lucide-react'
import type { Run } from '../../shared/model'
import type { LineNote, ReviewTalk, Said, Thread } from '../../shared/reviews'
import { locale, tr } from '../i18n'
import { Markdown } from '../sessions/markdown'
import { verify } from '../shell/controls'
import { preferencesStore as storage } from '../shell/preferences'
import { ago } from '../sidebar/state'
import { Counted } from './counted'

const place = (x: { file: string; line: number | null; start?: number | null }) =>
  x.file + (x.line ? ':' + (x.start && x.start !== x.line ? x.start + '–' : '') + x.line : '')
/** What reviewers wrote, as a request. It is somebody else's text, and the agent is told so. */
export const talkRequest = (list: Thread[]) =>
  [
    tr('remarkAsk'),
    ...list.map((x) =>
      [
        '- ' + place(x),
        ...(x.hunk ? ['```diff\n' + x.hunk.split('\n').slice(-8).join('\n') + '\n```'] : []),
        ...x.remarks.map((r) => `> ${r.author}: ` + r.body.trim().slice(0, 4000).replace(/\n/g, '\n> '))
      ].join('\n')
    )
  ]
    .join('\n\n')
    .slice(0, 60000)

/** Everything people said about a pull request, and the answers to it. */
export function Talk({
  sid,
  run,
  number,
  head,
  shown,
  annotate,
  openFile
}: {
  sid: number
  run: Run
  number: number
  head: string
  shown: boolean
  annotate: (text: string) => void
  openFile: (file: string, line?: number) => void
}) {
  const [talk, setTalk] = useState<ReviewTalk | null>()
  const seq = useRef(0)
  async function load() {
    const n = ++seq.current
    const next = await window.shikaki.call('prTalk', { sid, number }).catch(() => null)
    if (n === seq.current) setTalk(next)
  }
  useEffect(() => {
    if (shown) void load()
  }, [sid, number, head, shown])
  if (talk === undefined) return null
  if (talk === null)
    return (
      <p className="talkFailed" role="status">
        {tr('talkFailed')}
        <button className="quietButton" onClick={load}>
          {tr('refresh')}
        </button>
      </p>
    )
  const open = talk.threads.filter((x) => !x.resolved),
    settled = talk.threads.filter((x) => x.resolved)
  const card = (x: Thread) => (
    <ThreadCard
      key={x.id}
      {...{ sid, run, number, annotate, openFile }}
      head={talk.head}
      thread={x}
      again={load}
    />
  )
  return (
    <>
      {talk.threads.length > 0 && (
        <details open={open.length > 0} data-id="talkThreads">
          <summary>
            <ChevronRight className="chevron" />
            {tr('talkThreads')} {open.length}
            {open.length > 0 && (
              <button
                className="quietButton"
                data-id="talkAll"
                onClick={(e) => {
                  e.preventDefault()
                  annotate(talkRequest(open))
                }}
              >
                {tr('talkAll')}
              </button>
            )}
          </summary>
          {open.map(card)}
          {settled.length > 0 && (
            <details>
              <summary>
                <ChevronRight className="chevron" />
                {tr('talkSettled')} {settled.length}
              </summary>
              {settled.map(card)}
            </details>
          )}
          {talk.more && <small className="warnText">{tr('talkMore')}</small>}
        </details>
      )}
      {talk.said.length > 0 && (
        <details data-id="talkSaid">
          <summary>
            <ChevronRight className="chevron" />
            {tr('talkSaid')} {talk.said.length}
          </summary>
          {talk.said.map((x) => (
            <Words key={x.id} said={x} />
          ))}
        </details>
      )}
    </>
  )
}
const decisions: Record<string, string> = { APPROVED: 'hubApproved', CHANGES_REQUESTED: 'hubChanges' }
function Words({ said: x }: { said: Pick<Said, 'author' | 'at' | 'body'> & { state?: string } }) {
  return (
    <article className="talkWords">
      <small>
        <b>{x.author}</b> {ago(x.at, Date.now(), locale)}
        {x.state && decisions[x.state] && (
          <span className="pill" data-pull={x.state === 'APPROVED' ? 'opened' : 'failed'}>
            {tr(decisions[x.state])}
          </span>
        )}
      </small>
      <div className="rendered">
        <Markdown text={x.body} />
      </div>
    </article>
  )
}
function ThreadCard({
  sid,
  run,
  number,
  head,
  thread: x,
  annotate,
  openFile,
  again
}: {
  sid: number
  run: Run
  number: number
  head: string
  thread: Thread
  annotate: (text: string) => void
  openFile: (file: string, line?: number) => void
  again: () => Promise<void>
}) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState('')
  async function act(key: string, work: () => Promise<unknown>) {
    if (busy) return
    setBusy(key)
    try {
      await work()
      await again()
    } finally {
      setBusy('')
    }
  }
  const send = () =>
    act('reply', async () => {
      if (await run('answerThread', { sid, number, head, thread: x.id, body: body.trim() })) setBody('')
    })
  return (
    <section className="talkThread" data-thread={x.id} data-resolved={x.resolved}>
      <header>
        <button
          className="talkPlace clip"
          title={tr('openFile')}
          onClick={() => openFile(x.file, x.line ?? undefined)}
        >
          <FileCode />
          <span className="clip">{place(x)}</span>
        </button>
        {x.outdated && <small>{tr('talkOutdated')}</small>}
        <span className="grow" />
        <button
          className="iconButton"
          data-id="talkToAI"
          title={tr('talkToAI')}
          onClick={() => annotate(talkRequest([x]))}
        >
          <MessageSquareReply />
        </button>
        {x.mayResolve && (
          <button
            className="quietButton"
            data-id="settle"
            disabled={!!busy}
            onClick={() =>
              void act('settle', () =>
                run('settleThread', { sid, number, head, thread: x.id, resolved: !x.resolved })
              )
            }
          >
            {busy === 'settle' ? <i className="spinner" /> : x.resolved ? <RotateCcw /> : <CheckCheck />}
            {tr(x.resolved ? 'talkReopen' : 'talkSettle')}
          </button>
        )}
      </header>
      {x.hunk && !x.resolved && (
        <pre className="talkHunk">
          {x.hunk
            .split('\n')
            .slice(-5)
            .map((line, i) => (
              <span key={i} data-kind={line[0]}>
                {line + '\n'}
              </span>
            ))}
        </pre>
      )}
      {x.remarks.map((r) => (
        <Words key={r.id} said={r} />
      ))}
      {x.more && <small className="warnText">{tr('talkMore')}</small>}
      {x.mayReply && (
        <form
          className="talkReply"
          onSubmit={(e) => {
            e.preventDefault()
            if (body.trim()) void send()
          }}
        >
          <textarea
            rows={1}
            maxLength={20000}
            aria-label={tr('talkReply')}
            placeholder={tr('talkReply')}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          {(body || busy === 'reply') && (
            <button className="primary" data-id="sendReply" disabled={!body.trim() || !!busy}>
              {busy === 'reply' ? <i className="spinner" /> : <Send />}
              {tr('talkSend')}
            </button>
          )}
        </form>
      )}
    </section>
  )
}
/** Notes on lines that wait to be sent. They outlive a restart, because writing them takes time. */
export function useNotes(sid: number, number?: number) {
  const key = `notes:${sid}` as const
  const read = (): LineNote[] => {
    try {
      const kept = JSON.parse(storage.getItem(key) || 'null') as {
        number?: number
        notes?: LineNote[]
      } | null
      return kept && kept.number === number && Array.isArray(kept.notes) ? kept.notes : []
    } catch {
      return []
    }
  }
  const [notes, set] = useState<LineNote[]>([])
  useEffect(() => set(number ? read() : []), [sid, number])
  const change = (next: LineNote[]) => {
    set(next)
    if (next.length) storage.setItem(key, JSON.stringify({ number, notes: next }))
    else storage.removeItem(key)
  }
  return [notes, change] as const
}
/** The notes that were written beside the lines, before they go out as one review. */
export function Pending({
  sid,
  run,
  number,
  head,
  url,
  notes,
  change,
  sent
}: {
  sid: number
  run: Run
  number: number
  head: string
  url: string
  notes: LineNote[]
  change: (notes: LineNote[]) => void
  sent: () => void
}) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  if (!notes.length) return null
  return (
    <section className="pendingNotes" aria-label={tr('notesWaiting')}>
      <header>
        <b>
          <Counted name="notesCount" n={notes.length} />
        </b>
        <small>{tr('notesHere')}</small>
      </header>
      <ul>
        {notes.map((x, i) => (
          <li key={i}>
            <code className="clip">{place({ ...x, start: x.start ?? null })}</code>
            <textarea
              rows={1}
              maxLength={20000}
              aria-label={place({ ...x, start: x.start ?? null })}
              value={x.body}
              onChange={(e) => change(notes.map((n, at) => (at === i ? { ...n, body: e.target.value } : n)))}
            />
            <button
              className="iconButton"
              title={tr('removeNote')}
              onClick={() => change(notes.filter((_, at) => at !== i))}
            >
              <Trash2 />
            </button>
          </li>
        ))}
      </ul>
      <textarea
        rows={2}
        maxLength={20000}
        aria-label={tr('notesLead')}
        placeholder={tr('notesLead')}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <button
        className="primary"
        data-id="sendNotes"
        disabled={busy || notes.some((x) => !x.body.trim())}
        onClick={async () => {
          if (!(await verify(tr('sendNotes') + ' · #' + number + '\n' + url, true, tr('sendNotes')))) return
          setBusy(true)
          try {
            if (await run('sendNotes', { sid, number, head, notes, body })) {
              change([])
              setBody('')
              sent()
            }
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? <i className="spinner" /> : <Send />}
        {tr('sendNotes')}
      </button>
    </section>
  )
}
