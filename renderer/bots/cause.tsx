import { useState } from 'react'
import { CalendarClock, ChevronRight, GitCommitVertical, Mail, MessagesSquare, Moon } from 'lucide-react'
import type { Cause, Happening } from '../../core/bots/routine'
import type { When } from '../../shared/bots'
import type { ChatMessage } from '../../shared/model'
import { locale, tr } from '../i18n'
import { scheduleLabel } from '../sessions/chatSchedule'

/** How each beginning is shown, wherever it appears. */
export const beginnings = {
  time: { Icon: CalendarClock, label: 'routineHour', help: 'routineHour' },
  letter: { Icon: Mail, label: 'whenLetter', help: 'whenLetterHelp' },
  commit: { Icon: GitCommitVertical, label: 'whenCommit', help: 'whenCommitHelp' },
  answer: { Icon: MessagesSquare, label: 'whenAnswer', help: 'whenAnswerHelp' }
} satisfies Record<Happening | 'time', { Icon: typeof Mail; label: string; help: string }>
export const beginningOf = (when: When) => beginnings[when.kind === 'event' ? when.event : 'time']
export const whenLabel = (when: When) =>
  when.kind === 'event'
    ? [tr(beginnings[when.event].label), when.words && tr('routineWith').replace('{words}', when.words)]
        .filter(Boolean)
        .join(' · ')
    : scheduleLabel(when)
/** A moment to come, as one would say it: today, tomorrow, or the day. */
export function soon(at: number) {
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0)
  const days = Math.round((day(at) - day(Date.now())) / 86400000)
  const hour = new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  return days < 2
    ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(days, 'day') + ' ' + hour
    : new Date(at).toLocaleDateString(locale, { month: 'numeric', day: 'numeric', weekday: 'short' }) +
        ' ' +
        hour
}
type Told = { name: string; event: Happening | 'time'; body: string; causes: Cause[] }
/** Why the bot began by itself. What it was told is a click away. */
export function CauseLine({ m }: { m: ChatMessage }) {
  const { name, event, body, causes } = JSON.parse(m.body) as Told
  const { Icon, label } = beginnings[event] ?? beginnings.time
  const [open, setOpen] = useState(false)
  return (
    <div className="causeLine" data-event={event}>
      <button aria-expanded={open} title={tr(label)} onClick={() => setOpen(!open)}>
        <Icon />
        <b className="clip">{name}</b>
        {causes[0] && <span className="clip">{causes[0].title}</span>}
        {causes.length > 1 && <small className="tabular">+{causes.length - 1}</small>}
        <ChevronRight className="chevron" />
      </button>
      {open && (
        <div className="causeTold">
          <p>{body}</p>
          {causes.map((x, i) => (
            <blockquote key={i}>
              <b>{x.title}</b>
              <small>
                {[x.from, new Date(x.at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              <pre>{x.text}</pre>
            </blockquote>
          ))}
        </div>
      )}
    </div>
  )
}
/** It worked and found nothing worth a word. */
export function QuietLine({ m }: { m: ChatMessage }) {
  return (
    <p className="eventLine" data-event="quiet" title={m.body || undefined}>
      <Moon />
      {tr('routineQuiet')}
    </p>
  )
}
