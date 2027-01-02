import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronRight, Footprints } from 'lucide-react'
import { itemLimits, sideOf } from '../../core/bots/item'
import { ability } from '../../shared/abilities'
import type { Bot } from '../../shared/bots'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { useBegun } from '../knowledge/kept'
import { useNow } from '../shell/useNow'
import { ItemRow, NeedCard, OfferCard, type Show } from './itemCard'
import { RoutineForm, type Begun } from './routineForm'

const sections = {
  doing: 'itemsDoing',
  later: 'itemsLater',
  off: 'itemsOff',
  done: 'itemsDone'
} as const
/** Everything a bot takes care of. What waits for the person stands first. */
export function BotItems({
  bot,
  snapshot,
  run,
  show
}: {
  bot: Bot
  snapshot: Snapshot
  run: Run
  show: Show
}) {
  const page = useRef<HTMLDivElement>(null)
  const now = useNow(30000)
  const [draft = '', setDraft] = useBegun('items' + bot.id)
  const [busy, setBusy] = useState(false)
  const [form, open] = useState<Begun>()
  useEffect(() => page.current?.focus(), [bot.id])
  const of = (side: ReturnType<typeof sideOf>) => bot.items.filter((x) => sideOf(x) === side)
  const needs = of('needs')
  const offers = of('offers')
  const off = of('off').sort((a, b) => a.until! - b.until!)
  const rounds = bot.routines.find((x) => x.look)
  const unheld = ability(bot.provider).alone === 'none'
  const shared = { bot, snapshot, run, show, now }
  async function hand() {
    if (!draft.trim() || busy) return
    setBusy(true)
    if (await run('bots', { command: { do: 'itemNew', id: bot.id, body: draft.trim() } })) setDraft(undefined)
    setBusy(false)
  }
  return (
    <div
      className="place botItems"
      ref={page}
      tabIndex={-1}
      role="region"
      aria-label={tr('botItems')}
      data-id="botItemsPage"
    >
      <div className="routinePage">
        <form
          className="itemAnswer itemHand"
          onSubmit={(e) => {
            e.preventDefault()
            void hand()
          }}
        >
          <textarea
            rows={1}
            data-id="itemNew"
            aria-label={tr('itemNew').replace('{name}', bot.name)}
            placeholder={tr('itemNew').replace('{name}', bot.name)}
            disabled={bot.paused}
            maxLength={itemLimits.request}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              void hand()
            }}
          />
          <button className="iconButton" title={tr('send')} disabled={!draft.trim() || busy}>
            <ArrowUp />
          </button>
        </form>
        {needs.length > 0 && (
          <Section id="needs" title={tr('itemsNeeds')} count={needs.length}>
            {needs.map((x) => (
              <NeedCard key={x.id} item={x} {...shared} />
            ))}
          </Section>
        )}
        {offers.length > 0 && (
          <Section id="offers" title={tr('itemsOffers')} count={offers.length}>
            {offers.map((x) => (
              <OfferCard key={x.id} item={x} {...shared} />
            ))}
          </Section>
        )}
        {(Object.keys(sections) as (keyof typeof sections)[]).map((state) => {
          const list = state === 'off' ? off : of(state)
          return (
            list.length > 0 && (
              <Section
                key={state}
                id={state}
                title={tr(sections[state])}
                count={list.length}
                folds={state === 'done'}
              >
                <ul className="itemList">
                  {list.map((x) => (
                    <ItemRow key={x.id} item={x} {...shared} />
                  ))}
                </ul>
              </Section>
            )
          )
        })}
        {!bot.items.length && <p className="itemsNone">{tr('itemsNone')}</p>}
        {!rounds && (
          <div className="roundsCard">
            <i>
              <Footprints />
            </i>
            <span>
              <b>{tr('rounds')}</b>
              <small>{tr(unheld ? 'aiNotAlone' : 'roundsHelp')}</small>
            </span>
            <button
              data-id="roundsStart"
              disabled={unheld}
              onClick={() =>
                open({
                  name: tr('rounds'),
                  body: tr('roundsBody'),
                  look: true,
                  when: { kind: 'cron', expr: '0 9 * * 1-5', zone: '', catchup: true, act: false }
                })
              }
            >
              {tr('roundsStart')}
            </button>
          </div>
        )}
      </div>
      {form && <RoutineForm {...{ bot, run }} begun={form} close={() => open(undefined)} />}
    </div>
  )
}
export function Section({
  id,
  title,
  count,
  folds,
  children
}: {
  id: string
  title: string
  count: number
  folds?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(!folds)
  const head = (
    <>
      {title}
      <small className="tabular" key={count}>
        {count}
      </small>
    </>
  )
  return (
    <section className="itemSection" data-section={id}>
      <h2>
        {folds ? (
          <button aria-expanded={open} onClick={() => setOpen(!open)}>
            <ChevronRight className="chevron" />
            {head}
          </button>
        ) : (
          head
        )}
      </h2>
      {open && children}
    </section>
  )
}
