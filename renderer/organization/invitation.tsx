import { useEffect, useRef, useState } from 'react'
import { Building2, CircleAlert, ShieldCheck, UserPlus } from 'lucide-react'
import type { InvitationReply, LinkProblem } from '../../shared/organization/invitation'
import type { Run } from '../../shared/model'
import { fmt, tr } from '../i18n'
import { toast } from '../shell/toast'
import { keep } from './arrived'
import { Face } from './figures'

const sentences: Record<LinkProblem, string> = {
  link: 'linkUnreadable',
  used: 'linkUsed',
  late: 'linkLate',
  paused: 'linkPaused',
  limit: 'setupLimit',
  network: 'setupNetwork',
  known: 'linkKnown',
  changed: 'linkChanged',
  server: 'linkServer'
}
/** What an answer said, together with the link it belongs to. Only the two together can be joined. */
type Shown = Extract<InvitationReply, { status: 'shown' }> & { link: string }

/** One field for every kind of link. What it leads to is shown first, and joining is a second step. */
export function LinkCard({
  run,
  arrived,
  fill,
  done
}: {
  run: Run
  done: () => void
  /** A link that opened the app. */
  arrived?: { link: string }
  fill: (url: string, code: string) => void
}) {
  const [link, setLink] = useState('')
  const [busy, wait] = useState(false)
  const [problem, setProblem] = useState<LinkProblem>()
  const [shown, show] = useState<Shown>()
  // What is read out first is who joins what. Agreeing to it takes a step of its own.
  const name = useRef<HTMLElement>(null)
  useEffect(() => name.current?.focus(), [shown])
  /** Counts the links looked at. An answer to an earlier one comes too late. */
  const turn = useRef(0)
  const joining = useRef(false)
  const next = useRef('')
  function forget() {
    turn.current++
    wait(false)
    show(undefined)
    setProblem(undefined)
  }
  async function look(value: string) {
    forget()
    const mine = turn.current
    wait(true)
    const reply = await run('invitation', { command: { do: 'look', link: value } })
    if (mine !== turn.current) return
    wait(false)
    if (reply?.status === 'shown') show({ ...reply, link: value })
    else if (reply?.status === 'fill') fill(reply.url, reply.code)
    else if (reply?.status === 'failed') setProblem(reply.problem)
  }
  useEffect(() => {
    if (!arrived) return
    // What was agreed to is finished first.
    if (joining.current) {
      next.current = arrived.link
      return
    }
    setLink(arrived.link)
    void look(arrived.link)
  }, [arrived])
  async function accept({ link, invited, host }: Shown) {
    wait(true)
    joining.current = true
    const reply = await run('invitation', { command: { do: 'join', link, org: invited.org, host } })
    joining.current = false
    wait(false)
    const other = next.current
    next.current = ''
    if (reply?.status === 'joined') {
      if (other) keep(other)
      toast(tr('connected'), { kind: 'done' })
      return done()
    }
    if (other) {
      setLink(other)
      return look(other)
    }
    if (reply?.status !== 'failed') return
    if (reply.problem !== 'network' && reply.problem !== 'limit') show(undefined)
    setProblem(reply.problem)
  }
  const trouble = problem && (
    <div className="nextStep trouble" role="alert" data-problem={problem}>
      <CircleAlert />
      <span>{tr(sentences[problem])}</span>
    </div>
  )
  return (
    <form
      className="joinCard"
      data-id="linkCard"
      onSubmit={(e) => {
        e.preventDefault()
        if (shown) void accept(shown)
        else if (link.trim()) void look(link)
      }}
    >
      <header>
        <span className="settingIcon">
          <Building2 />
        </span>
        <div>
          <h2>{tr('joinOrg')}</h2>
          <p>{tr('joinOrgHelp')}</p>
        </div>
      </header>
      {shown ? (
        <>
          <div className="invitedLine" data-id="invited">
            <Face name={shown.invited.person} />
            <div>
              <b ref={name} tabIndex={-1} data-id="invitedName">
                {tr('invitedAs').replace('{name}', () => shown.invited.person)}
              </b>
              <small>
                {[shown.invited.name, tr(shown.invited.access), shown.invited.team]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
          </div>
          <dl className="invitedFacts">
            <dt>{tr('linkHost')}</dt>
            <dd>
              <code>{shown.host}</code>
            </dd>
            {shown.invited.expires && (
              <>
                <dt>{tr('linkUntil')}</dt>
                <dd>{fmt(Date.parse(shown.invited.expires))}</dd>
              </>
            )}
            <dt>{tr('isShared')}</dt>
            <dd>{tr('isSharedList')}</dd>
            <dt>{tr('notShared')}</dt>
            <dd>{tr('notSharedList')}</dd>
          </dl>
          <p className="footnote">{tr('invitedWrong')}</p>
          {trouble}
          <footer>
            <span className="grow" />
            <button
              type="button"
              data-id="otherLink"
              disabled={busy}
              onClick={() => {
                forget()
                setLink('')
              }}
            >
              {tr('cancelChoice')}
            </button>
            <button className="primary" data-id="joinLink" disabled={busy}>
              {busy ? <i className="spinner" /> : <UserPlus />}
              {tr('joinNow')}
            </button>
          </footer>
        </>
      ) : (
        <>
          <label className="field">
            {tr('inviteLink')}
            <input
              name="link"
              data-autosave
              type="password"
              className="mono"
              autoComplete="off"
              spellCheck={false}
              placeholder="shikaki://join/…"
              value={link}
              onChange={(e) => {
                forget()
                setLink(e.target.value)
              }}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text').trim()
                if (!text.includes('shikaki://')) return
                e.preventDefault()
                setLink(text)
                void look(text)
              }}
            />
          </label>
          {trouble}
          <footer>
            <small className="grow calmLine">
              <ShieldCheck />
              {tr('linkNoAccount')}
            </small>
            <button className="primary" data-id="lookLink" disabled={busy || !link.trim()}>
              {busy && <i className="spinner" />}
              {tr('linkLook')}
            </button>
          </footer>
        </>
      )}
    </form>
  )
}
