import { useEffect, useState } from 'react'
import { enough } from '../../core/bots/tidy'
import { ability } from '../../shared/abilities'
import type { Bot, BotCommand } from '../../shared/bots'
import type { Run, Snapshot } from '../../shared/model'
import { locale, tr } from '../i18n'
import { undo } from '../knowledge/changes'
import type { Place } from '../knowledge/usePlace'
import { useNow } from '../shell/useNow'
import { ago, StateMark } from '../sidebar/state'
import { soon } from './cause'

const days = [1, 2, 3, 4, 5, 6, 0]
const longDay = (day: number) => new Date(2023, 0, 1 + day).toLocaleDateString(locale, { weekday: 'long' })
/** The day and the hour of a rhythm. The day is “*” when it is every one. */
function read(expr = '') {
  const [, minute, hour, day] = /^(\d+) (\d+) \* \* (\*|[0-6])$/.exec(expr) ?? []
  return { day: day ?? '*', clock: hour ? hour.padStart(2, '0') + ':' + minute.padStart(2, '0') : '09:00' }
}
/** When a bot puts its memory in order, what came of it, and the way back. */
export function TidyMemory({
  bot,
  snapshot,
  run,
  place: { view, act },
  show
}: {
  bot: Bot
  snapshot: Snapshot
  run: Run
  place: Place
  show: (sid: number) => void
}) {
  const { tidy } = bot
  const now = useNow(30000)
  const unheld = tidy ? tidy.loose : ability(bot.provider).alone === 'none'
  const known = read(tidy?.when.kind === 'cron' ? tidy.when.expr : undefined)
  const [clock, setClock] = useState(known.clock)
  const [busy, setBusy] = useState(false)
  useEffect(() => setClock(known.clock), [known.clock])
  const order = (command: BotCommand) => run('bots', { command })
  const write = (day: string, time: string, off = false) => {
    const [hour, minute] = time.split(':').map(Number)
    return order({
      do: 'routine',
      id: bot.id,
      name: tr('tidyName'),
      body: tr('tidyBody'),
      tidy: true,
      off,
      when: {
        kind: 'cron',
        expr: `${minute} ${hour} * * ${day}`,
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        // Nobody keeps a computer running for this. It is done when the app opens again.
        catchup: true,
        act: false
      }
    })
  }
  async function begin() {
    setBusy(true)
    const id = tidy?.id ?? (await write(known.day, clock, true))?.id
    if (id) await order({ do: 'routineNow', routine: id })
    setBusy(false)
  }
  const working = !!tidy && snapshot.running.includes(tidy.sid)
  const loose = view?.memories.filter((x) => x.source !== 'own').length ?? 0
  const change = view?.changes.find((x) => x.id === tidy?.last?.change)
  const said = !tidy?.last
    ? ''
    : tidy.last.state === 'failed'
      ? tr('tidyFailed')
      : tidy.last.state !== 'done'
        ? tr(tidy.last.state)
        : change?.undone
          ? tr('changeUndone')
          : change
            ? tr('tidyDone').replace('{n}', String(change.items.length))
            : tr('tidyNothing')
  return (
    <div className="tidyMemory" data-id="tidyMemory">
      <div className="wayRow">
        <span>
          {tr('tidyName')}
          <small>{tr(unheld ? 'aiNotAlone' : 'tidyHelp')}</small>
        </span>
        <div className="row">
          {tidy?.on && (
            <input
              type="time"
              data-id="tidyClock"
              aria-label={tr('runAt')}
              value={clock}
              required
              onChange={(e) => setClock(e.target.value)}
              onBlur={() => {
                if (!clock) setClock(known.clock)
                else if (clock !== known.clock) void write(known.day, clock)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          )}
          <select
            data-id="tidyRhythm"
            disabled={unheld && !tidy?.on}
            aria-label={tr('frequency')}
            value={tidy?.on ? known.day : ''}
            onChange={(e) =>
              void (e.target.value
                ? write(e.target.value, clock || known.clock)
                : order({ do: 'routineOn', routine: tidy!.id, on: false }))
            }
          >
            <option value="">{tr('learnOff')}</option>
            <option value="*">{tr('daily')}</option>
            <optgroup label={tr('weekly')}>
              {days.map((x) => (
                <option key={x} value={x}>
                  {longDay(x)}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
      </div>
      <div className="tidyLast row">
        {working || tidy?.last ? (
          <button
            className="quietButton"
            data-id="tidyLast"
            title={tidy!.last?.said || tr('openIt')}
            onClick={() => show(tidy!.sid)}
          >
            <StateMark state={working ? 'running' : tidy!.last!.state === 'failed' ? 'failed' : 'done'} />
            <span className="clip">{working ? tr('tidyWorking') : said}</span>
            {!working && <time>{ago(tidy!.last!.at, now, locale)}</time>}
          </button>
        ) : (
          <small>{loose < enough && tr('tidyFew')}</small>
        )}
        {!working && change && !change.undone && (
          <button className="quietButton" data-id="tidyUndo" onClick={() => void undo(act, change.id)}>
            {tr('takeBack')}
          </button>
        )}
        <span className="grow" />
        {tidy?.due && !bot.paused && (
          <small className="routineNext">{tr('routineNext').replace('{time}', soon(tidy.due))}</small>
        )}
        <button
          data-id="tidyNow"
          data-busy={busy || working}
          disabled={busy || working || unheld || bot.paused || loose < enough}
          onClick={() => void begin()}
        >
          {tr('tidyNow')}
        </button>
      </div>
    </div>
  )
}
