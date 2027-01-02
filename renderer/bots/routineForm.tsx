import { useEffect, useState } from 'react'
import { happenings, routineLimits } from '../../core/bots/routine'
import { ability } from '../../shared/abilities'
import type { Bot, When } from '../../shared/bots'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { accessLook } from '../sessions/access'
import { localTime, weekday } from '../sessions/chatSchedule'
import { Modal } from '../shell/modal'
import { beginnings, soon } from './cause'

export type Begun = {
  routine?: number
  /** Its conversation, which may have another AI than the bot. */
  sid?: number
  name?: string
  body?: string
  when?: When
  look?: boolean
}
type Rhythm = 'cron' | 'interval' | 'once' | 'custom'
const rhythms: Record<Rhythm, string> = {
  cron: 'routineDays',
  interval: 'interval',
  once: 'once',
  custom: 'routineCustom'
}
const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const pad = (n: string) => n.padStart(2, '0')
/** The days and the hour of a simple rhythm. Others are written as they are. */
function simple(expr: string) {
  const match = /^([0-5]?\d) ([01]?\d|2[0-3]) \* \* (\*|1-5|[0-6](?:,[0-6])*)$/.exec(expr.trim())
  if (!match) return
  const [, minute, hour, days] = match
  return {
    clock: pad(hour) + ':' + pad(minute),
    week: days === '*' ? [] : days === '1-5' ? [1, 2, 3, 4, 5] : days.split(',').map(Number)
  }
}
const written = (week: number[]) => (week.join() === '1,2,3,4,5' ? '1-5' : week.join(',') || '*')
/** Writes down when a bot begins by itself and what it does then. */
export function RoutineForm({
  bot,
  run,
  begun,
  close
}: {
  bot: Bot
  run: Run
  begun: Begun
  close: () => void
}) {
  const timed = begun.when && begun.when.kind !== 'event' ? begun.when : undefined
  const event = begun.when?.kind === 'event' ? begun.when : undefined
  const plain = timed?.kind === 'cron' ? simple(timed.expr) : undefined
  const [name, setName] = useState(begun.name ?? '')
  const [body, setBody] = useState(begun.body ?? '')
  const [byEvent, setByEvent] = useState(!!event)
  const [rhythm, setRhythm] = useState<Rhythm>(
    timed?.kind === 'cron' && !plain ? 'custom' : (timed?.kind ?? 'cron')
  )
  const [clock, setClock] = useState(plain?.clock ?? '09:00')
  const [week, setWeek] = useState(plain ? plain.week : [1, 2, 3, 4, 5])
  const [minutes, setMinutes] = useState(timed?.kind === 'interval' ? timed.expr : '60')
  const [moment, setMoment] = useState(
    localTime(timed?.kind === 'once' ? timed.expr : new Date(Date.now() + 3600000).toISOString())
  )
  const [cron, setCron] = useState(timed?.kind === 'cron' ? timed.expr : '0 9 1 * *')
  const [act, setAct] = useState(timed?.act ?? false)
  const [catchup, setCatchup] = useState(timed?.catchup ?? false)
  const [happening, setHappening] = useState(event?.event ?? 'commit')
  const [words, setWords] = useState(event?.words ?? '')
  const [times, setTimes] = useState<number[]>()
  const [busy, setBusy] = useState(false)
  const zone = timed?.zone || here()
  const [hour, minute] = clock.split(':')
  const date = new Date(moment)
  const expr = {
    cron: clock ? [Number(minute), Number(hour), '*', '*', written(week)].join(' ') : '',
    interval: minutes,
    once: Number.isFinite(date.getTime()) ? date.toISOString() : '',
    custom: cron
  }[rhythm]
  const kind = rhythm === 'custom' ? 'cron' : rhythm
  const look = !!begun.look
  const { alone } = ability(bot.chats.find((x) => x.id === begun.sid)?.provider ?? bot.provider)
  const acts = alone === 'act' && bot.access !== 'read'
  useEffect(() => {
    if (byEvent) return
    let live = true
    const timer = setTimeout(
      () =>
        window.shikaki.call('due', { kind, expr, zone }).then(
          (next) => live && setTimes(next),
          () => live && setTimes([])
        ),
      160
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [byEvent, kind, expr, zone])
  const ready = !!body.trim() && !busy && alone !== 'none' && (byEvent || !!times?.length)
  async function save() {
    if (!ready) return
    setBusy(true)
    const kept = await run('bots', {
      command: {
        do: 'routine',
        id: bot.id,
        ...(begun.routine && { routine: begun.routine }),
        name: name.trim(),
        body: body.trim(),
        ...(look && { look }),
        when: byEvent
          ? { kind: 'event', event: happening, words: words.trim() }
          : { kind, expr, zone, catchup, act }
      }
    })
    setBusy(false)
    if (kept) close()
  }
  return (
    <Modal
      title={tr(begun.routine ? 'routineEdit' : 'routineNew')}
      close={close}
      busy={busy}
      wide
      id="routineForm"
    >
      <form
        className="dialogForm routineForm"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.nativeEvent.isComposing) return
          e.preventDefault()
          void save()
        }}
      >
        <label className="field">
          <span>{tr('routineBody')}</span>
          <textarea
            data-id="routineBody"
            rows={4}
            value={body}
            maxLength={routineLimits.body}
            placeholder={tr('routineBodyExample')}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        {look && <p className="routineReads">{tr('roundsHelp')}</p>}
        <div className="field">
          <span>{tr('routineWhen')}</span>
          <div hidden={look} className="segments routineSides" role="group" aria-label={tr('routineWhen')}>
            <button type="button" data-id="byHour" aria-pressed={!byEvent} onClick={() => setByEvent(false)}>
              {tr('routineHour')}
            </button>
            <button type="button" data-id="byEvent" aria-pressed={byEvent} onClick={() => setByEvent(true)}>
              {tr('routineEvent')}
            </button>
          </div>
        </div>
        {byEvent ? (
          <>
            <div className="happenings" role="radiogroup" aria-label={tr('routineEvent')}>
              {happenings.map((x) => {
                const { Icon, label, help } = beginnings[x]
                return (
                  <button
                    type="button"
                    key={x}
                    role="radio"
                    data-happening={x}
                    aria-checked={happening === x}
                    onClick={() => setHappening(x)}
                  >
                    <Icon />
                    <b>{tr(label)}</b>
                    <small>{tr(help)}</small>
                  </button>
                )
              })}
            </div>
            <label className="field">
              <span>{tr('routineWords')}</span>
              <input
                data-id="routineWords"
                value={words}
                maxLength={routineLimits.words}
                placeholder={tr('routineWordsExample')}
                onChange={(e) => setWords(e.target.value)}
              />
              <small>{tr('routineWordsHelp')}</small>
            </label>
            <p className="routineReads">{tr('routineReads')}</p>
          </>
        ) : (
          <>
            <div className="routineHours">
              <select
                data-id="routineRhythm"
                aria-label={tr('frequency')}
                value={rhythm}
                onChange={(e) => setRhythm(e.target.value as Rhythm)}
              >
                {(Object.keys(rhythms) as Rhythm[]).map((x) => (
                  <option key={x} value={x}>
                    {tr(rhythms[x])}
                  </option>
                ))}
              </select>
              {rhythm === 'cron' && (
                <>
                  <input
                    type="time"
                    data-id="routineClock"
                    aria-label={tr('runAt')}
                    value={clock}
                    required
                    onChange={(e) => setClock(e.target.value)}
                  />
                  <div className="quickWeek" role="group" aria-label={tr('jobWeek')} title={tr('jobWeek')}>
                    {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={week.includes(d)}
                        onClick={() =>
                          setWeek((old) =>
                            old.includes(d) ? old.filter((x) => x !== d) : [...old, d].sort()
                          )
                        }
                      >
                        {weekday(d)}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {rhythm === 'interval' && (
                <input
                  type="number"
                  data-id="routineMinutes"
                  aria-label={tr('interval')}
                  min={1}
                  max={525600}
                  required
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
              )}
              {rhythm === 'once' && (
                <input
                  type="datetime-local"
                  data-id="routineMoment"
                  aria-label={tr('runAt')}
                  min={localTime(new Date().toISOString())}
                  required
                  value={moment}
                  onChange={(e) => setMoment(e.target.value)}
                />
              )}
              {rhythm === 'custom' && (
                <input
                  data-id="routineCron"
                  aria-label={tr('cron')}
                  className="mono"
                  maxLength={100}
                  required
                  value={cron}
                  onChange={(e) => setCron(e.target.value)}
                />
              )}
            </div>
            <p
              className="routineTimes"
              data-id="routineTimes"
              data-bad={times?.length === 0}
              aria-live="polite"
            >
              {times?.length === 0
                ? tr('routineNever')
                : times?.length
                  ? tr('routineNext').replace('{time}', times.slice(0, 3).map(soon).join(' · '))
                  : ''}
            </p>
            <div className="wayRows">
              <label className="wayRow" hidden={look}>
                <span>
                  {tr('routineAct')}
                  <small>
                    {tr(
                      alone !== 'act' ? 'routineActAI' : acts ? 'routineActHelp' : 'routineActNone'
                    ).replace('{access}', tr(accessLook(bot.access, bot.provider).label))}
                  </small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  data-id="routineAct"
                  disabled={!acts}
                  checked={act && acts}
                  onChange={(e) => setAct(e.target.checked)}
                />
              </label>
              <label className="wayRow">
                <span>{tr('catchup')}</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={catchup}
                  onChange={(e) => setCatchup(e.target.checked)}
                />
              </label>
            </div>
          </>
        )}
        <label className="field">
          <span>{tr('botName')}</span>
          <input
            data-id="routineName"
            value={name}
            maxLength={60}
            placeholder={tr('routineNameExample')}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {alone === 'none' && <p className="notice">{tr('aiNotAlone')}</p>}
        <div className="modalFoot">
          <span className="grow" />
          <button type="button" disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button type="submit" className="primary" data-id="saveRoutine" data-busy={busy} disabled={!ready}>
            {tr(begun.routine ? 'save' : 'routineYes')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
