import { useState } from 'react'
import {
  BookOpen,
  CalendarClock,
  Check,
  CircleX,
  FileText,
  Inbox,
  MessageSquareQuote,
  MessagesSquare,
  MoreHorizontal,
  Quote,
  RotateCw,
  Scale,
  Send,
  Share2,
  UserRound
} from 'lucide-react'
import type { Reply, Request } from '../../shared/ipc'
import { fmt, statusLabel, tr } from '../i18n'
import { Group, PageHead } from '../settings/parts'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { HandOver, HandoffCard } from '../work/handoff'
import { abilities, useDirectory, useRead, type OrgProps } from './data'

type Item = Reply<'operations'>['shared'][number]
type Command = Request<'operations'>['command']
const kinds = {
  instructions: FileText,
  conversation: MessagesSquare,
  playbook: BookOpen,
  policy: Scale,
  schedule: CalendarClock,
  inbox: Inbox
} as const
/** Work passed from person to person, and notes that a team keeps in one place. */
export function Shared({
  org,
  run,
  sid,
  leave,
  annotate
}: OrgProps & { sid?: number; leave: () => void; annotate: (text: string) => void }) {
  const { can } = abilities(org)
  const work = useRead(() => run('exchange', { command: { action: 'exchange' } }), org.org)
  const notes = useRead(() => run('operations', { command: { action: 'shared' } }), org.org)
  const directory = useDirectory(run, true)
  const [window, open] = useState<'hand' | 'share'>()
  const [filter, setFilter] = useState<'open' | 'done'>('open')
  const people = directory.data?.people ?? []
  const name = (id: string) => people.find((x) => x.id === id)?.person ?? ''
  const unitName = (id: string) => directory.data?.departments.find((x) => x.id === id)?.name ?? org.name
  const packets = (work.data ?? []).filter((x) => !x.packet.artifact).sort((a, b) => b.sent - a.sent)
  const mine = packets.filter(
    (x) => (x.state === 'pending' && x.to === org.self) || (x.state === 'review' && x.approver === org.self)
  )
  const moving = packets.filter((x) => !mine.includes(x) && ['pending', 'open', 'review'].includes(x.state))
  const past = packets.filter((x) => ['done', 'cancelled'].includes(x.state))
  const finished = (x: Item) => ['done', 'failed'].includes(x.state)
  const list = (notes.data?.shared ?? [])
    .filter((x) => finished(x) === (filter === 'done'))
    .sort((a, b) => (a.due || Infinity) - (b.due || Infinity) || b.created - a.created)
  async function send(command: Command, text?: string) {
    const reply = await run('operations', { command })
    if (reply) {
      notes.setData(reply)
      if (text) toast(tr(text), { kind: 'done' })
    }
    return reply
  }
  const resolve = (x: Item, part: Partial<Extract<Command, { action: 'resolve' }>>, text: string) =>
    send(
      {
        action: 'resolve',
        id: x.id,
        revision: x.revision,
        schedule: x.kind === 'schedule',
        owner: '',
        state: 'done',
        ...part
      },
      text
    )
  const cards = (items: typeof packets) =>
    items.map((item) => (
      <HandoffCard
        key={item.id + item.revision}
        {...{ item, run, name, sid, leave }}
        self={org.self}
        changed={work.reload}
      />
    ))
  return (
    <>
      <PageHead title={tr('sharedWork')} help={tr('sharedWorkHelp')}>
        {can('use') && (
          <button data-id="shareNote" onClick={() => open('share')}>
            <Share2 />
            {tr('share')}
          </button>
        )}
        {can('use') && (
          <button
            className="primary"
            data-id="handOver"
            disabled={!sid}
            title={sid ? undefined : tr('needsFolder')}
            onClick={() => open('hand')}
          >
            <Send />
            {tr('handOver')}
          </button>
        )}
      </PageHead>
      <Group title={tr('yourTurn')} plain id="handoffs">
        {mine.length ? (
          cards(mine)
        ) : (
          <div className="emptyCard">
            <Inbox />
            <p>
              {tr(
                work.state === 'loading' ? 'loading' : work.state === 'failed' ? 'readFailed' : 'noHandoffs'
              )}
            </p>
            {work.state === 'failed' && <button onClick={work.reload}>{tr('tryAgain')}</button>}
          </div>
        )}
      </Group>
      {moving.length > 0 && (
        <Group title={tr('onTheWay')} plain>
          {cards(moving)}
        </Group>
      )}
      <Group
        id="notes"
        title={tr('teamNotes')}
        action={
          <div className="segments" role="group" aria-label={tr('status')}>
            {(['open', 'done'] as const).map((key) => (
              <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {tr(key === 'open' ? 'openNotes' : 'done')}
              </button>
            ))}
          </div>
        }
      >
        {list.length ? (
          list.map((x) => {
            const Icon = kinds[x.kind]
            const editable = !finished(x) && (x.owner === org.self || can('manage'))
            const late = !finished(x) && x.due > 0 && x.due * 1000 < Date.now()
            const actions = (e: React.MouseEvent) =>
              openMenu(e, [
                { label: tr('note'), icon: <Quote />, run: () => annotate(x.body) },
                editable && '-',
                ...(editable
                  ? people
                      .filter((p) => !p.revoked && p.id !== x.owner)
                      .slice(0, 12)
                      .map((p) => ({
                        label: tr('passTo').replace('{name}', p.person),
                        icon: <UserRound />,
                        run: () => void resolve(x, { owner: p.id }, 'saved')
                      }))
                  : []),
                editable && '-',
                editable && {
                  label: tr('markFailed'),
                  icon: <CircleX />,
                  danger: true,
                  run: () => void resolve(x, { state: 'failed' }, 'saved')
                }
              ])
            return (
              <article key={x.id} className="noteRow" onContextMenu={actions}>
                <span className="settingIcon" title={tr(x.kind)}>
                  <Icon />
                </span>
                <div>
                  <p>{x.body}</p>
                  <small>
                    {[tr(x.kind), x.scope === 'org' ? org.name : unitName(x.unit), name(x.owner)]
                      .filter(Boolean)
                      .join(' · ')}
                    {x.due > 0 && (
                      <span data-late={late}>
                        {' · '}
                        {fmt(x.due * 1000)}
                      </span>
                    )}
                    {finished(x) && ' · ' + statusLabel(x.state)}
                  </small>
                </div>
                {editable && (
                  <button className="quietButton" onClick={() => resolve(x, {}, 'done')}>
                    <Check />
                    {tr('markDone')}
                  </button>
                )}
                <button className="iconButton" title={tr('more')} aria-haspopup="menu" onClick={actions}>
                  <MoreHorizontal />
                </button>
              </article>
            )
          })
        ) : (
          <div className="groupEmpty" role="status">
            {tr(notes.state === 'loading' ? 'loading' : notes.state === 'failed' ? 'readFailed' : 'noNotes')}
            {notes.state === 'failed' && (
              <button className="quietButton" data-id="retryNotes" onClick={() => void notes.reload()}>
                <RotateCw />
                {tr('tryAgain')}
              </button>
            )}
          </div>
        )}
      </Group>
      {past.length > 0 && (
        <Group title={tr('pastHandoffs')} plain>
          {cards(past.slice(0, 20))}
        </Group>
      )}
      {window === 'hand' && sid && (
        <HandOver
          {...{ sid, run }}
          self={org.self}
          close={(sent) => {
            open(undefined)
            if (sent) void work.reload()
          }}
        />
      )}
      {window === 'share' && (
        <ShareNote
          {...{ org, run, send }}
          people={people.filter((x) => !x.revoked)}
          units={directory.data?.departments ?? []}
          close={() => open(undefined)}
        />
      )}
    </>
  )
}
export function ShareNote({
  org,
  run,
  send,
  people,
  units,
  close,
  ...initial
}: Omit<OrgProps, 'open'> & {
  kind?: Item['kind']
  body?: string
  due?: number
  send: (command: Command, text?: string) => Promise<unknown>
  people: Reply<'directory'>['people']
  units: Reply<'directory'>['departments']
  close: () => void
}) {
  const [kind, setKind] = useState<Item['kind']>(initial.kind ?? 'instructions')
  const [unit, setUnit] = useState('')
  const [owner, setOwner] = useState(org.self)
  const [body, setBody] = useState(initial.body ?? '')
  const [due, setDue] = useState(
    initial.due ? new Date(initial.due).toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T') : ''
  )
  const [busy, wait] = useState(false)
  const dated = kind === 'schedule' || kind === 'inbox'
  const place = units.find((x) => x.id === unit)
  // Scheduled items belong to a department, and somebody inside it answers for them.
  const members = dated
    ? people.filter((p) => p.units.some((id) => units.find((x) => x.id === id)?.path.includes(unit)))
    : people
  const person = members.some((x) => x.id === owner) ? owner : (members[0]?.id ?? '')
  return (
    <Modal title={tr('shareTitle')} close={close} busy={busy} wide id="shareDialog">
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          const done = await send(
            {
              action: 'share',
              scope: place ? (place.kind === 'team' ? 'team' : 'department') : 'org',
              kind,
              unit,
              body: body.trim(),
              due: dated && due ? Math.floor(Date.parse(due) / 1000) : 0,
              owner: person,
              notify: person
            },
            'sharedNow'
          )
          wait(false)
          if (done) close()
        }}
      >
        <div className="chips" role="radiogroup" aria-label={tr('share')}>
          {Object.entries(kinds).map(([key, Icon]) => (
            <button
              type="button"
              role="radio"
              key={key}
              aria-checked={kind === key}
              onClick={() => setKind(key as Item['kind'])}
            >
              <Icon />
              {tr(key)}
            </button>
          ))}
        </div>
        <div className="field">
          <span className="row">
            <label htmlFor="shareBody" className="grow">
              {tr('shareBody')}
            </label>
            <button
              type="button"
              className="quietButton"
              onClick={async () => {
                const state = await run('state')
                if (state)
                  setBody(
                    state.messages
                      .slice(-2)
                      .map((x) => x.body)
                      .join('\n\n')
                      .slice(0, 8000)
                  )
              }}
            >
              <MessageSquareQuote />
              {tr('quoteLast')}
            </button>
          </span>
          <textarea
            id="shareBody"
            autoFocus
            required
            rows={5}
            maxLength={8000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        <div className="formPair">
          <label className="field">
            {tr('shareWith')}
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="" disabled={dated}>
                {tr('everyone')}
              </option>
              {units.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.path.map((id) => units.find((u) => u.id === id)?.name).join(' / ')}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {tr('assignee')}
            <select value={person} onChange={(e) => setOwner(e.target.value)}>
              {members.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.person}
                </option>
              ))}
            </select>
          </label>
          {dated && (
            <label className="field">
              {tr('dueBy')}
              <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
          )}
        </div>
        {dated && (!unit || !members.length) && (
          <p className="footnote">{tr(unit ? 'nobodyInUnit' : 'chooseUnitFirst')}</p>
        )}
        <footer className="modalFoot">
          <small className="grow">{tr('shareSends').replace('{name}', place?.name ?? org.name)}</small>
          <button type="button" onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button className="primary" disabled={!body.trim() || !person || (dated && !unit) || busy}>
            {busy ? <i className="spinner" /> : <Share2 />}
            {tr('share')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
