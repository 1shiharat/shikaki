import { useEffect, useRef, useState } from 'react'
import { Bell, SlidersHorizontal } from 'lucide-react'
import { botLimits, notices } from '../../core/bots/bot'
import type { Bot, BotCommand } from '../../shared/bots'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { Card, Instructions, Memories } from '../knowledge/place'
import { Switch } from '../knowledge/switch'
import { usePlace } from '../knowledge/usePlace'
import { unnamed } from './ai'
import { FaceField, WayFields, type Way } from './fields'
import { BotSkills } from './skills'
import { TidyMemory } from './tidy'

const role = { title: 'botRole', help: 'botRoleHelp', example: 'botRoleExample', add: 'botRoleAdd' }
const noticeNames = { needs: 'noticeNeeds', done: 'noticeDone', failed: 'noticeFailed' }
type Change = Omit<Extract<BotCommand, { do: 'change' }>, 'do' | 'id'>
/** Who a bot is: its face and name, its role, what it remembers and how it works. */
export function AboutBot({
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
  // Whatever the bot did may have changed what it knows about itself.
  const moved = bot.chats.reduce((sum, x) => sum + x.updated, 0) + snapshot.running.length
  const place = usePlace(run, 0, undefined, bot.id)
  const page = useRef<HTMLDivElement>(null)
  const [name, setName] = useState(bot.name)
  const [picture, setPicture] = useState('')
  useEffect(() => page.current?.focus(), [bot.id])
  useEffect(() => void place.act({ do: 'get' }), [moved])
  useEffect(() => setName(bot.name), [bot.name])
  useEffect(() => {
    if (!bot.picture) return setPicture('')
    void window.shikaki
      .call('bots', { command: { do: 'picture', id: bot.id } })
      .then((x) => setPicture(x.picture ?? ''))
  }, [bot.picture])
  // A service without a model could answer nothing, so the AI before it stays until there is one.
  const [draft, setDraft] = useState<Partial<Way>>()
  useEffect(() => setDraft(undefined), [bot.id])
  const change = (next: Change) => run('bots', { command: { do: 'change', id: bot.id, ...next } })
  function work(next: Partial<Way>) {
    const whole = { ...draft, ...next }
    const waits = unnamed(snapshot, { ...bot, ...whole })
    setDraft(waits ? whole : undefined)
    if (!waits) void change(whole)
  }
  function rename() {
    const next = name.trim()
    if (next && next !== bot.name) void change({ name: next })
    else setName(bot.name)
  }
  return (
    <div
      className="place botAbout"
      ref={page}
      tabIndex={-1}
      role="region"
      aria-label={bot.name}
      data-id="aboutBot"
    >
      <div className="placeGrid">
        <div className="placeKept">
          <Instructions place={place} owner={'bot' + bot.id} words={role} max={botLimits.role} />
          <Memories place={place} bot={bot.name} show={show}>
            <TidyMemory {...{ bot, snapshot, run, place, show }} />
          </Memories>
        </div>
        <aside className="placeKept">
          <section className="keptCard botLooks">
            <FaceField
              look={{ hue: bot.hue, seed: bot.seed, picture }}
              change={(x) => {
                if (x.picture !== undefined) setPicture(x.picture)
                void change(x)
              }}
            />
            <input
              data-id="botRename"
              aria-label={tr('botName')}
              value={name}
              maxLength={botLimits.name}
              onChange={(e) => setName(e.target.value)}
              onBlur={rename}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setName(bot.name)
                }
              }}
            />
          </section>
          <Card id="botWay" title={tr('botWay')} help={tr('botWayHelp')} icon={<SlidersHorizontal />}>
            <div className="wayRows">
              <WayFields way={{ ...bot, ...draft }} draft={!!draft} {...{ snapshot, run }} change={work} />
            </div>
          </Card>
          <BotSkills {...{ bot, run }} />
          <Card id="botNotices" title={tr('botNotices')} help={tr('botNoticeHelp')} icon={<Bell />}>
            <div className="wayRows">
              {notices.map((x) => (
                <label className="wayRow" key={x}>
                  <span>{tr(noticeNames[x])}</span>
                  <Switch
                    label={tr(noticeNames[x])}
                    on={bot.notify[x]}
                    change={(on) => change({ notify: { [x]: on } })}
                  />
                </label>
              ))}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  )
}
