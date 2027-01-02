import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Inbox, Play, Plug, ScanSearch, SlidersHorizontal } from 'lucide-react'
import type { Reader } from '../../../shared/integrations/mcp'
import { officialOf } from '../../../shared/integrations/official'
import type { Card, CardKind, Press, TalkItem } from '../../../shared/integrations/talk'
import { providerName, tr } from '../../i18n'
import { ProviderMark } from '../../shell/providerMark'
import { serviceName } from '../names'
import { argText, Unmarked } from '../tools/args'
import { SnagCard } from '../tools/ask'
import { everyText } from '../tools/finish'
import { ToolDialog, type Place, type Start } from '../tools/form'
import { Samples } from '../tools/reply'
import { FoundServers, KeyField, Whole } from '../tools/servers'

type Item = Extract<TalkItem, { by: 'card' }>
type Props = Place & {
  item: Item
  busy: boolean
  ai?: Reader
  press: (what: Press) => void
  openInbox: () => void
}
/** A title is only what the server likes to be read. The name is what is called. */
const calledBy = (title: string, tool: string) => (title && title !== tool ? `${title} (${tool})` : tool)
/** What a card leaves behind once it was decided on. */
const after: Partial<Record<CardKind, string>> = {
  start: 'feedOverStart',
  key: 'feedOverStart',
  found: 'feedOverStart',
  try: 'feedOverTry'
}
/** Changes its height together with what is in it, unless the person wants things to stand still. */
function Swap({ state, children }: { state: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const before = useRef<{ state: string; height: number }>(undefined)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const height = el.offsetHeight
    const was = before.current
    before.current = { state, height }
    if (was?.state === state || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timing = { duration: 180, easing: 'ease-out' }
    if (was)
      el.animate(
        [
          { height: was.height + 'px', overflow: 'clip' },
          { height: height + 'px', overflow: 'clip' }
        ],
        timing
      )
    el.firstElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], timing)
  })
  return (
    <div className="askCard" ref={box}>
      {children}
    </div>
  )
}
/** The buttons of a card: a way out on the left of the one it is about. */
function Choice({
  label,
  icon,
  busy,
  waits,
  go,
  drop,
  note
}: {
  label: string
  icon: ReactNode
  busy?: boolean
  /** What was pressed is under way. */
  waits?: boolean
  go: () => void
  drop: () => void
  note?: ReactNode
}) {
  return (
    <div className="cardActions">
      {note && <small className="grow">{note}</small>}
      <button data-id="dropCard" disabled={busy} onClick={drop}>
        {tr('feedTalkDrop')}
      </button>
      <button className="primary" data-id="goCard" data-main disabled={busy} onClick={go}>
        {waits ? <i className="spinner" /> : icon}
        {tr(label)}
      </button>
    </div>
  )
}
export function TalkCard({ item, busy: working, ai, press, openInbox, ...place }: Props) {
  const { card, over, rev } = item
  const busy = working || item.busy
  const [adjusting, adjust] = useState<Start>()
  const go = () => press({ act: 'go' })
  const drop = () => press({ act: 'drop' })
  const byHand = async (plan: Extract<Card, { kind: 'plan' }>) => {
    const { question, fields, name, every, reader } = plan
    const reply = await place.run('feeds', { command: { do: 'trial', trial: plan.trial } })
    adjust({ question, fields, name, every, reader, trial: reply?.trial })
  }
  const leftover = over === 'dropped' ? 'feedOverDropped' : over && after[card.kind]
  if (over || card.kind === 'past')
    return card.kind === 'past' && !over ? (
      <p className="askStep">{tr('feedOverPast')}</p>
    ) : leftover ? (
      <p className="askStep" data-id="cardOver">
        {tr(leftover)}
      </p>
    ) : null
  return (
    <>
      <Swap state={card.kind + rev}>
        <section className="linkCard" data-card={card.kind} data-busy={item.busy}>
          {inside()}
        </section>
      </Swap>
      {adjusting && (
        <ToolDialog
          {...place}
          start={adjusting}
          close={() => adjust(undefined)}
          done={(feed) => {
            adjust(undefined)
            press({ act: 'linked', feed })
          }}
        />
      )}
    </>
  )
  function inside() {
    switch (card.kind) {
      case 'look':
        return (
          <>
            <p>{tr('feedTalkLookHelp')}</p>
            <Choice label="feedTalkLookGo" icon={<ScanSearch />} {...{ busy, waits: item.busy, go, drop }} />
          </>
        )
      case 'found':
        return (
          <>
            <b>{tr('feedTalkFound')}</b>
            <FoundServers
              rows={card.rows}
              busy={busy}
              bring={({ name, file, print }) => press({ act: 'bring', name, file, print })}
            />
          </>
        )
      case 'start':
        return (
          <>
            <b>{card.server.name}</b>
            <Whole {...card.server} />
            <Choice
              label="feedStart"
              icon={<Play />}
              note={tr('serverTrust')}
              {...{ busy, waits: item.busy, go, drop }}
            />
          </>
        )
      case 'try': {
        const { server, title, question, warned } = card
        const { args, detail } = question
        const rows = [...Object.entries(args), ...Object.entries(detail?.args ?? {})]
        return (
          <>
            <p>
              {tr('feedTryHelp')
                .replace('{server}', () => server.name)
                .replace('{tool}', () => calledBy(title, question.tool))}
              {detail && ' ' + tr('feedTalkTryDetail').replace('{tool}', () => detail.tool)}
            </p>
            {rows.length > 0 && (
              <dl className="argTable" title={[question.tool, detail?.tool].filter(Boolean).join(' · ')}>
                {rows.map(([name, value], n) => (
                  <div key={n}>
                    <dt>{name}</dt>
                    <dd>{argText(value)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {warned.map((x) => (
              <Unmarked key={x} tool={x} />
            ))}
            <Choice
              label="feedTry"
              icon={<Play />}
              note={ai && tr('feedTalkSeen').replace('{name}', () => providerName(ai.provider))}
              {...{ busy, waits: item.busy, go, drop }}
            />
          </>
        )
      }
      case 'key': {
        const { server, login } = card
        const service = login ? officialOf(server.name, server.place) : undefined
        return (
          <>
            <p>{tr(login ? 'feedNeedsLogin' : 'feedTalkKey').replace('{name}', () => server.name)}</p>
            {service ? (
              <div className="cardActions">
                <button
                  className="primary"
                  data-id="openOfficial"
                  data-main
                  onClick={() => place.official(service)}
                >
                  <ProviderMark name={service} />
                  {tr('feedOfficial')}
                </button>
              </div>
            ) : (
              <KeyField
                server={server}
                busy={busy}
                drop={drop}
                give={(name, value) => press({ act: 'key', name, value })}
              />
            )}
          </>
        )
      }
      case 'plan':
        return (
          <>
            <header className="planHead">
              <ProviderMark name="mcp" />
              <b className="clip">{card.name}</b>
              <small className="clip">{card.server.name}</small>
            </header>
            <Samples rows={card.samples} />
            <p className="planFacts">
              {[everyText(card.every), tr('feedReads')].join(' · ')}
              {card.reader && (
                <small>{tr('feedGoesTo').replace('{name}', () => providerName(card.reader!.provider))}</small>
              )}
            </p>
            <div className="cardActions">
              <button data-id="adjustPlan" disabled={busy} onClick={() => void byHand(card)}>
                <SlidersHorizontal />
                {tr('feedAdjust')}
              </button>
              <span className="grow" />
              <button className="primary" data-id="goCard" data-main disabled={busy} onClick={go}>
                {item.busy ? <i className="spinner" /> : <Plug />}
                {tr('connect')}
              </button>
            </div>
          </>
        )
      case 'linked':
        return (
          <div className="linkedCard">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="10" pathLength="1" />
              <path d="m7.5 12.5 3 3 6-6.5" pathLength="1" />
            </svg>
            <span className="grow">
              <b>{tr('feedTalkLinked')}</b>
              <small className="clip">
                {card.name} · {tr('lettersRead').replace('{n}', String(card.count))}
              </small>
            </span>
            <button className="primary" data-id="openInbox" data-main onClick={openInbox}>
              <Inbox />
              {tr('feedTalkInbox')}
            </button>
          </div>
        )
      case 'failed':
        return (
          <SnagCard
            snag={card.snag}
            name={card.server?.name ?? 'MCP'}
            place={card.server?.place}
            busy={busy}
            fix={() => press({ act: 'fix' })}
            official={place.official}
          />
        )
      case 'official':
        return (
          <>
            <p>{tr('feedTalkOfficial').replace('{name}', () => serviceName(card.service))}</p>
            <div className="cardActions">
              <button
                className="primary"
                data-id="openOfficial"
                data-main
                onClick={() => place.official(card.service)}
              >
                <ProviderMark name={card.service} />
                {tr('feedOfficial')}
              </button>
            </div>
          </>
        )
      case 'silent':
        return (
          <div className="snagCard" role="alert">
            <div>
              <span>{tr('feedTalkSilent')}</span>
              <button data-id="fixIt" data-main disabled={busy} onClick={() => press({ act: 'fix' })}>
                {tr('tryAgain')}
              </button>
            </div>
            {card.detail && (
              <details>
                <summary>{tr('details')}</summary>
                <pre>{card.detail}</pre>
              </details>
            )}
          </div>
        )
    }
  }
}
