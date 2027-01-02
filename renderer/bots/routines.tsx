import { useEffect, useRef, useState } from 'react'
import { Ellipsis, Footprints, MessageSquare, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { plainLine } from '../../core/text/markdown'
import { ability } from '../../shared/abilities'
import type { Bot, Routine, RoutineCommand } from '../../shared/bots'
import type { Run, Snapshot } from '../../shared/model'
import { locale, tr } from '../i18n'
import { Switch } from '../knowledge/switch'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'
import { useNow } from '../shell/useNow'
import { ago, StateMark } from '../sidebar/state'
import { beginningOf, beginnings, soon, whenLabel } from './cause'
import { RoutineForm, type Begun } from './routineForm'

/** Starting points that show what can set a bot going. */
const ideas: { name: string; body: string; when: Begun['when'] }[] = [
  {
    name: 'ideaMorning',
    body: 'ideaMorningBody',
    when: { kind: 'cron', expr: '0 9 * * 1-5', zone: '', catchup: true, act: false }
  },
  { name: 'ideaCommits', body: 'ideaCommitsBody', when: { kind: 'event', event: 'commit', words: '' } },
  { name: 'ideaAnswers', body: 'ideaAnswersBody', when: { kind: 'event', event: 'answer', words: '' } },
  { name: 'ideaLetters', body: 'ideaLettersBody', when: { kind: 'event', event: 'letter', words: '' } }
]
/** What a bot does by itself, what it suggests, and what came of it. */
export function BotRoutines({
  bot,
  snapshot,
  run,
  show
}: {
  bot: Bot
  snapshot: Snapshot
  run: Run
  show: (sid: number) => void
}) {
  const page = useRef<HTMLDivElement>(null)
  const [form, open] = useState<Begun>()
  const now = useNow(30000)
  useEffect(() => page.current?.focus(), [bot.id])
  const act = (command: RoutineCommand) => run('bots', { command })
  const offers = bot.routines.filter((x) => x.offered)
  const rest = bot.routines.filter((x) => !x.offered)
  const unheld = ability(bot.provider).alone === 'none'
  const edit = (x: Routine) =>
    open({ routine: x.id, sid: x.sid, name: x.name, body: x.body, when: x.when, look: x.look })
  async function remove(x: Routine) {
    const text = tr('routineGoneAsk').replace('{name}', x.name)
    if (await verify(text, true, tr('routineGone'), tr('cancelChoice'), true))
      await act({ do: 'routineGone', routine: x.id })
  }
  async function begin(x: Routine) {
    if (await act({ do: 'routineNow', routine: x.id }))
      toast(tr('routineBegun').replace('{name}', x.name), {
        kind: 'info',
        action: { label: tr('openIt'), run: () => show(x.sid) }
      })
  }
  return (
    <div
      className="place botRoutines"
      ref={page}
      tabIndex={-1}
      role="region"
      aria-label={tr('botRoutines')}
      data-id="botRoutinesPage"
    >
      <div className="routinePage">
        <header>
          <p>{tr('routineHelp')}</p>
          <button className="primary" data-id="newRoutine" disabled={unheld} onClick={() => open({})}>
            <Plus />
            {tr('routineNew')}
          </button>
        </header>
        {(unheld || bot.routines.some((x) => x.loose)) && (
          <p className="notice" data-id="routineUnheld">
            {tr('aiNotAlone')}
          </p>
        )}
        {offers.map((x) => (
          <section className="routineOffer" key={x.id} data-routine={x.id}>
            <small className="offerMark">{tr('routineOffer').replace('{name}', bot.name)}</small>
            <Words {...{ x, bot }} />
            <p>{x.body}</p>
            <div className="row">
              <button
                className="primary"
                data-id="routineYes"
                disabled={x.loose}
                onClick={() => void act({ do: 'routineOn', routine: x.id, on: true })}
              >
                {tr('routineYes')}
              </button>
              <button onClick={() => edit(x)}>{tr('routineChange')}</button>
              <span className="grow" />
              <button
                className="quietButton"
                data-id="routineNo"
                onClick={() => void act({ do: 'routineGone', routine: x.id })}
              >
                {tr('routineNo')}
              </button>
            </div>
          </section>
        ))}
        {rest.length > 0 && (
          <ul className="routineList">
            {rest.map((x) => {
              const working = snapshot.running.includes(x.sid)
              const waiting = snapshot.waiting.includes(x.sid)
              const over = x.when.kind === 'once' && !x.due
              return (
                <li key={x.id} data-routine={x.id} data-on={x.on && !bot.paused && !over && !x.loose}>
                  <div className="routineTop">
                    <button className="routineMain" onClick={() => edit(x)}>
                      <Words {...{ x, bot }} />
                    </button>
                    {!over && (
                      <Switch
                        label={x.name}
                        on={x.on}
                        change={(on) => act({ do: 'routineOn', routine: x.id, on })}
                      />
                    )}
                    <button
                      className="iconButton"
                      data-id="routineMenu"
                      title={tr('actions')}
                      onClick={(e) =>
                        openMenu(e, [
                          !bot.paused &&
                            !x.loose && {
                              id: 'routineNow',
                              label: tr('routineNow'),
                              icon: <Play />,
                              run: () => void begin(x)
                            },
                          {
                            id: 'routineEdit',
                            label: tr('routineEdit'),
                            icon: <Pencil />,
                            run: () => edit(x)
                          },
                          {
                            id: 'routineTalk',
                            label: tr('routineTalk'),
                            icon: <MessageSquare />,
                            run: () => show(x.sid)
                          },
                          '-',
                          {
                            id: 'routineGone',
                            label: tr('routineGone'),
                            icon: <Trash2 />,
                            danger: true,
                            run: () => void remove(x)
                          }
                        ])
                      }
                    >
                      <Ellipsis />
                    </button>
                  </div>
                  <p className="routineBody">{x.body}</p>
                  <button
                    className="routineLast"
                    data-id="routineLast"
                    disabled={!x.last && !working}
                    onClick={() => show(x.sid)}
                  >
                    {x.last || working ? (
                      <>
                        <StateMark
                          state={
                            waiting
                              ? 'waiting'
                              : working
                                ? 'running'
                                : x.last?.state === 'failed'
                                  ? 'failed'
                                  : 'done'
                          }
                        />
                        <span className="grow clip">
                          {waiting
                            ? tr('waiting')
                            : working
                              ? tr('running')
                              : x.last!.state === 'done' && x.last!.role === 'quiet'
                                ? tr('routineQuiet')
                                : (x.last!.state === 'done' && plainLine(x.last!.said)) || tr(x.last!.state)}
                        </span>
                        {x.last && !working && <time>{ago(x.last.at, now, locale)}</time>}
                      </>
                    ) : (
                      <span className="grow">{tr('routineFresh')}</span>
                    )}
                    {x.due && !bot.paused ? (
                      <span className="routineNext">{tr('routineNext').replace('{time}', soon(x.due))}</span>
                    ) : (
                      (!x.on || bot.paused || over || x.loose) && (
                        <span className="routineNext">
                          {tr(
                            over
                              ? 'routineOver'
                              : bot.paused
                                ? 'botPaused'
                                : x.on
                                  ? 'routineLoose'
                                  : 'routineOff'
                          )}
                        </span>
                      )
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {!bot.routines.length && !unheld && (
          <div className="routineIdeas">
            <h2>{tr('routineNone')}</h2>
            <ul>
              {ideas.map((x) => {
                const { Icon, label } = x.when?.kind === 'event' ? beginnings[x.when.event] : beginnings.time
                return (
                  <li key={x.name}>
                    <button
                      data-idea={x.name}
                      onClick={() => open({ name: tr(x.name), body: tr(x.body), when: x.when })}
                    >
                      <i>
                        <Icon />
                      </i>
                      <span>
                        <b>{tr(x.name)}</b>
                        <small>{x.when?.kind === 'event' ? tr(label) : whenLabel(x.when!)}</small>
                      </span>
                      <Plus />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
      {form && <RoutineForm {...{ bot, run }} begun={form} close={() => open(undefined)} />}
    </div>
  )
}
function Words({ x, bot }: { x: Routine; bot: Bot }) {
  const { Icon } = x.look ? { Icon: Footprints } : beginningOf(x.when)
  return (
    <span className="routineWords">
      <i>
        <Icon />
      </i>
      <span>
        <b className="clip">{x.name}</b>
        <small className="clip">
          {whenLabel(x.when)}
          {x.when.kind !== 'event' &&
            x.when.act &&
            bot.access !== 'read' &&
            ability(bot.provider).alone === 'act' && (
              <em>
                {' · '}
                {tr('routineActs')}
              </em>
            )}
        </small>
      </span>
    </span>
  )
}
