import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarClock, Plus, Trash2, ArrowRight } from 'lucide-react'
import { unrestricted } from '../../shared/catalog'
import type { Job, Snapshot, Run } from '../../shared/model'
import { fmt, locale, tr, providerName } from '../i18n'
import { verify } from '../shell/controls'

export function localTime(expr: string) {
  const date = new Date(expr)
  if (!Number.isFinite(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export const weekday = (day: number) =>
  new Date(2023, 0, 1 + day).toLocaleDateString(locale, { weekday: 'short' })
export function scheduleLabel(job: Pick<Job, 'kind' | 'expr'>) {
  if (job.kind === 'once') return tr('once')
  if (job.kind === 'cron') {
    const match = /^(\d+) (\d+) \* \* (\*|1-5|[0-6](?:,[0-6])*)$/.exec(job.expr)
    if (match) {
      const [, minute, hour, days] = match
      const label =
        days === '*'
          ? tr('daily')
          : days === '1-5'
            ? tr('weekday')
            : days
                .split(',')
                .map((d) => weekday(Number(d)))
                .join(' ')
      return label + ' ' + hour.padStart(2, '0') + ':' + minute.padStart(2, '0')
    }
  }
  const minutes = job.kind === 'interval' ? Number(job.expr) : 0
  if (minutes)
    return minutes % 60
      ? tr('everyMinutes').replace('{n}', String(minutes))
      : tr('everyHours').replace('{n}', String(minutes / 60))
  return tr(job.kind) + ' · ' + job.expr
}

export async function cancelJob(job: Job, run: Run) {
  if (
    await verify(
      tr('cancelJob') + '?\n' + job.body + '\n' + scheduleLabel(job) + ' · ' + job.zone,
      true,
      tr('cancelJob'),
      tr('keep'),
      true
    )
  )
    await run('unschedule', { id: job.id })
}
export function mismatch(job: Job, data: Snapshot) {
  return job.provider !== data.t?.provider || job.model !== data.t?.model
}
export function JobStatus({
  job,
  data,
  run,
  hasRunNow = false
}: {
  job: Job
  data: Snapshot
  run: Run
  hasRunNow?: boolean
}) {
  const completed = !job.due && job.latest === 'done'
  return (
    <>
      {job.latest && (
        <small data-id="lastRun">
          {tr('lastRun')} · {tr(job.latest)}
        </small>
      )}
      {mismatch(job, data) && (hasRunNow || !completed) && (
        <div className={completed ? 'row wrap' : 'jobWarning'} role={completed ? undefined : 'alert'}>
          {completed ? <small>{tr('rerunModel')}</small> : tr('jobMismatch')}
          <button
            data-id="restoreModel"
            onClick={() =>
              run('provider', {
                sid: job.sid,
                provider: job.provider,
                model: job.model,
                effort: job.effort ?? (data.t?.provider === job.provider ? data.t.effort : '')
              })
            }
          >
            {tr('restore')} · {providerName(job.provider)} {job.model || tr('auto')}
          </button>
        </div>
      )}
    </>
  )
}
type QuickDraft = {
  manualTime?: string
  adding: boolean
  kind: Job['kind']
  week: number[]
  body: string
  value: string
}
const drafts = new Map<number, QuickDraft>()
export function hasScheduleDraft() {
  return drafts.size > 0
}
function oneHourFromNow() {
  return localTime(new Date(Date.now() + 3600000).toISOString())
}
export function ChatSchedule({ data, run, manage }: { data: Snapshot; run: Run; manage: () => void }) {
  const popup = useRef<HTMLDivElement>(null)
  const sid = data.t!.id
  const initial = drafts.get(sid)
  const [adding, add] = useState(initial?.adding ?? false)
  const [kind, choose] = useState<Job['kind']>(initial?.kind ?? 'once')
  const [week, select] = useState<number[]>(initial?.week ?? [])
  const [manualTime, rememberTime] = useState(initial?.manualTime)
  const [value, change] = useState(initial?.value ?? '')
  const [busy, lock] = useState(false)
  const [failed, fail] = useState(false)
  const [body, write] = useState(initial?.body ?? '')
  useEffect(() => {
    if (body || manualTime !== undefined || kind !== 'once' || week.length)
      drafts.set(sid, { adding, kind, week, body, value, manualTime })
    else drafts.delete(sid)
  }, [sid, adding, kind, week, body, value, manualTime])
  function refreshTime() {
    if (kind === 'once' && manualTime === undefined && (!value || !body || Date.parse(value) <= Date.now()))
      change(oneHourFromNow())
  }
  const items = data.jobs.filter((job) => !job.paused)
  const active = items.filter((job) => job.due)
  const warn = active.some((job) => mismatch(job, data))
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const blocked = unrestricted(data.t!.provider)
  const label =
    tr('chatSchedule') +
    (active.length ? ' (' + active.length + ')' : '') +
    (warn ? ' · ' + tr('jobMismatch') : '')
  return (
    <>
      <button
        className="scheduleTrigger"
        data-id="chatSchedule"
        title={label}
        aria-label={label}
        popoverTarget="chatJobs"
      >
        <CalendarClock />
        {!!active.length && <b>{active.length}</b>}
      </button>
      {warn && (
        <button className="jobWarning clip" role="alert" popoverTarget="chatJobs" title={tr('jobMismatch')}>
          {tr('jobMismatch')}
        </button>
      )}
      {createPortal(
        <div
          popover="auto"
          ref={popup}
          onBeforeToggle={(e) => {
            if (adding && e.newState === 'open') refreshTime()
          }}
          id="chatJobs"
          aria-label={tr('chatSchedule')}
        >
          <div className="row">
            <strong className="grow">{tr('chatSchedule')}</strong>
            {!adding && (
              <button
                data-id="quickAdd"
                onClick={() => {
                  refreshTime()
                  fail(false)
                  add(true)
                }}
              >
                <Plus />
                {tr('addItem')}
              </button>
            )}
          </div>
          <p>{tr('jobHint')}</p>
          {!adding && !items.length && <p>{tr('nothing')}</p>}
          {!!items.length && (
            <ul>
              {items.map((job) => (
                <li className="row" key={job.id}>
                  <div className="grow">
                    <strong className="clip" title={job.body}>
                      {job.body}
                    </strong>
                    <small>
                      {scheduleLabel(job)}
                      {job.due ? ' · ' + fmt(job.due) : ''}
                    </small>
                    <JobStatus {...{ job, data, run }} />
                  </div>
                  <button
                    title={tr('cancelJob')}
                    aria-label={tr('cancelJob') + ' ' + job.body.slice(0, 60)}
                    onClick={async () => {
                      popup.current?.hidePopover()
                      await cancelJob(job, run)
                    }}
                  >
                    <Trash2 />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {adding && (
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                if (busy || blocked || !body.trim()) return
                const [hour, minute] = value.split(':')
                const expr =
                  kind === 'once'
                    ? new Date(value).toISOString()
                    : kind === 'interval'
                      ? value
                      : [Number(minute), Number(hour), '*', '*', week.join(',') || '*'].join(' ')
                lock(true)
                const result = await run('schedule', { kind, expr, zone, body, sid, catchup: false })
                lock(false)
                fail(!result)
                if (result) {
                  write('')
                  rememberTime(undefined)
                  choose('once')
                  select([])
                  add(false)
                }
              }}
            >
              <div className="row" role="group" aria-label={tr('frequency')}>
                {(['once', 'cron', 'interval'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={kind === k}
                    onClick={() => {
                      if (k !== kind)
                        change(
                          k === 'once' ? (manualTime ?? oneHourFromNow()) : k === 'cron' ? '09:00' : '60'
                        )
                      choose(k)
                      fail(false)
                    }}
                  >
                    {tr(k === 'cron' ? 'frequency' : k)}
                  </button>
                ))}
              </div>
              <label>
                {tr(kind === 'interval' ? 'interval' : 'runAt')} · {zone}
                {kind === 'once' ? (
                  <input
                    type="datetime-local"
                    name="value"
                    key={kind}
                    required
                    min={localTime(new Date().toISOString())}
                    value={value}
                    onChange={(e) => {
                      rememberTime(e.target.value)
                      change(e.target.value)
                    }}
                  />
                ) : kind === 'cron' ? (
                  <input
                    key={kind}
                    type="time"
                    name="value"
                    required
                    value={value}
                    onChange={(e) => change(e.target.value)}
                  />
                ) : (
                  <input
                    key={kind}
                    type="number"
                    name="value"
                    required
                    value={value}
                    onChange={(e) => change(e.target.value)}
                    min={1}
                    max={525600}
                  />
                )}
              </label>
              {kind === 'cron' && (
                <div>
                  <small>{tr('jobWeek')}</small>
                  <div className="quickWeek">
                    {Array.from({ length: 7 }, (_, d) => (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={week.includes(d)}
                        onClick={() =>
                          select((old) => (old.includes(d) ? old.filter((x) => x !== d) : [...old, d].sort()))
                        }
                      >
                        {weekday(d)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <textarea
                aria-label={tr('jobPrompt')}
                placeholder={tr('jobSample')}
                required
                maxLength={100000}
                rows={3}
                value={body}
                onChange={(e) => write(e.target.value)}
              />
              <small>
                {providerName(data.t!.provider)} {data.t!.model}
              </small>
              {(blocked || failed) && <p role="alert">{tr(blocked ? 'cliWarning' : 'invalid')}</p>}
              <div className="row">
                <div className="grow" />
                <button type="button" disabled={busy} onClick={() => add(false)}>
                  {tr('cancelChoice')}
                </button>
                <button className="primary" disabled={busy || blocked || !body.trim()}>
                  {tr('createJob')}
                </button>
              </div>
            </form>
          )}
          <button
            data-id="manageSchedule"
            onClick={() => {
              popup.current?.hidePopover()
              manage()
            }}
          >
            {tr('schedule')} · {tr('history')}
            <ArrowRight />
          </button>
        </div>,
        document.body
      )}
    </>
  )
}
