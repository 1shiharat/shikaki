import { useEffect, useState } from 'react'
import { CalendarClock, CalendarOff, Pause, Play, Trash2 } from 'lucide-react'
import { unrestricted } from '../../shared/catalog'
import type { Run, Snapshot } from '../../shared/model'
import { fmt, tr } from '../i18n'
import { cancelJob, JobStatus, localTime, mismatch, scheduleLabel } from '../sessions/chatSchedule'
import { Batch } from '../shell/controls'
import { ProviderMark } from '../shell/providerMark'
import { toast } from '../shell/toast'
import { StateMark } from '../sidebar/state'
import { Group, PageHead } from './parts'

const days = ['1-5', '*', '1']
const recurrences = ['weekday', 'daily', 'monday']
function recurrence(expr: string) {
  const [minute, hour, date, month, day, ...extra] = expr.split(' ')
  const index = days.indexOf(day)
  if (
    index < 0 ||
    date !== '*' ||
    month !== '*' ||
    extra.length ||
    !/^([0-5]?\d)$/.test(minute) ||
    !/^([01]?\d|2[0-3])$/.test(hour)
  )
    return
  return { index, clock: hour.padStart(2, '0') + ':' + minute.padStart(2, '0') }
}
type ScheduleDraft = {
  kind: 'cron' | 'once' | 'interval'
  expr: string
  zone: string
  custom: boolean
  prompt: string
  catchup: boolean
}
const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const drafts = new Map<number, ScheduleDraft>()
export function Schedule({ sid, data, run }: { sid: number; data: Snapshot; run: Run }) {
  const [draft, set] = useState<ScheduleDraft>(
    () =>
      drafts.get(sid) ?? {
        kind: 'cron',
        expr: '0 9 * * 1-5',
        zone: here(),
        custom: false,
        prompt: '',
        catchup: false
      }
  )
  const { kind, expr, zone, custom, prompt, catchup } = draft
  const change = (part: Partial<ScheduleDraft>) => set((old) => ({ ...old, ...part }))
  const [times, setTimes] = useState<number[]>([])
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    drafts.set(sid, draft)
  }, [sid, draft])
  const repeat = kind === 'cron' && !custom ? recurrence(expr) : undefined
  const blocked = unrestricted(data.t?.provider || '')
  function setClock(clock: string, index: number) {
    const [hour, minute] = clock.split(':')
    change({
      kind: 'cron',
      custom: false,
      expr: [Number(minute), Number(hour), '*', '*', days[index]].join(' ')
    })
  }
  function choose(next: string) {
    const index = recurrences.indexOf(next)
    if (index >= 0) return setClock(repeat?.clock || '09:00', index)
    if (next === 'once')
      change({
        kind: 'once',
        custom: false,
        zone: here(),
        expr: new Date(Date.now() + 3600000).toISOString()
      })
    else if (next === 'interval') change({ kind: 'interval', custom: false, zone: here(), expr: '60' })
    else change({ kind: 'cron', custom: true, expr: kind === 'cron' ? expr : '0 9 * * 1-5' })
  }
  useEffect(() => {
    let live = true
    const timer = setTimeout(
      () =>
        window.shikaki
          .call('due', { kind, zone, expr })
          .then((result) => {
            if (live) setTimes(result)
          })
          .catch(() => {
            if (live) setTimes([])
          }),
      220
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [kind, expr, zone])
  const templates = data.plugins.filter((p) => p.schedule)
  const chosen = repeat ? recurrences[repeat.index] : kind
  return (
    <div className="sheet wide">
      <PageHead title={tr('schedule')} help={tr('jobHint')}>
        <span className="contextChip" title={tr('conversation')}>
          <ProviderMark name={data.t?.provider || 'local'} />
          <span className="clip">{data.t?.title || tr('new')}</span>
        </span>
      </PageHead>
      <div className="twoColumns">
        <form
          className="planCard"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!prompt.trim() || saving) return
            setSaving(true)
            const saved = await run('schedule', { kind, expr, zone, sid, body: prompt, catchup })
            setSaving(false)
            if (!saved) return
            set((old) => (old.prompt === prompt ? { ...old, prompt: '' } : old))
            toast(tr('jobAdded'), { kind: 'done' })
          }}
        >
          <textarea
            name="body"
            aria-label={tr('jobPrompt')}
            value={prompt}
            onChange={(e) => change({ prompt: e.target.value })}
            required
            rows={4}
            placeholder={tr('jobSample')}
          />
          {templates.length > 0 && (
            <div className="chips">
              {templates.map((p) => (
                <button
                  type="button"
                  data-id="template"
                  key={p.name}
                  onClick={() => {
                    if (p.schedule)
                      change({
                        custom: false,
                        kind: p.schedule.kind,
                        expr: p.schedule.expr,
                        zone: p.schedule.zone,
                        prompt: p.schedule.body
                      })
                  }}
                >
                  <CalendarClock />
                  {p.name}
                </button>
              ))}
            </div>
          )}
          <div className="chips" role="radiogroup" aria-label={tr('frequency')} data-id="frequency">
            {[...recurrences, 'once', 'interval', 'cron'].map((key) => (
              <button
                type="button"
                role="radio"
                key={key}
                data-value={key}
                aria-checked={chosen === key}
                onClick={() => choose(key)}
              >
                {tr(key)}
              </button>
            ))}
          </div>
          <div className="planWhen">
            <label>
              {tr(repeat || kind === 'once' ? 'runAt' : kind)}
              {repeat ? (
                <input
                  type="time"
                  data-id="clock"
                  required
                  value={repeat.clock}
                  onChange={(e) => {
                    if (e.target.value) setClock(e.target.value, repeat.index)
                  }}
                />
              ) : kind === 'once' ? (
                <input
                  type="datetime-local"
                  required
                  value={localTime(expr)}
                  onChange={(e) =>
                    change({ expr: e.target.value ? new Date(e.target.value).toISOString() : '' })
                  }
                />
              ) : (
                <input
                  name="expr"
                  type={kind === 'interval' ? 'number' : 'text'}
                  min={1}
                  max={525600}
                  value={expr}
                  required
                  onChange={(e) => change({ expr: e.target.value })}
                />
              )}
            </label>
            <label>
              {tr('zone')}
              <input
                name="zone"
                readOnly={kind !== 'cron'}
                aria-label={tr('zone')}
                list="zones"
                value={zone}
                onChange={(e) => change({ zone: e.target.value })}
              />
              <datalist id="zones">
                {Intl.supportedValuesOf('timeZone').map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </datalist>
            </label>
          </div>
          <div className="planNext" role="status">
            <small>{tr('nextRun')}</small>
            {times.length ? times.map((time) => <span key={time}>{fmt(time)}</span>) : tr('invalid')}
          </div>
          <label className="planCheck">
            <input
              type="checkbox"
              role="switch"
              name="catchup"
              checked={catchup}
              onChange={(e) => change({ catchup: e.target.checked })}
            />
            {tr('catchup')}
          </label>
          {blocked && (
            <p className="notice" role="alert">
              {tr('cliWarning')}
            </p>
          )}
          <button className="primary" disabled={blocked || saving || !prompt.trim() || !times.length}>
            <CalendarClock />
            {tr('createJob')}
          </button>
        </form>
        <div>
          <Group title={`${tr('scheduled')} ${data.jobs.length || ''}`} plain={!data.jobs.length}>
            {data.jobs.length ? (
              <Batch
                values={data.jobs}
                render={(job) => (
                  <article className="jobItem" key={job.id} data-paused={!!job.paused}>
                    <header>
                      <ProviderMark name={job.provider} />
                      <b className="grow">{scheduleLabel(job)}</b>
                      {!!job.due && (
                        <button
                          className="iconButton"
                          data-id="pause"
                          title={tr(job.paused ? 'resume' : 'pause')}
                          onClick={() =>
                            run('jobControl', { sid, id: job.id, mode: job.paused ? 'resume' : 'pause' })
                          }
                        >
                          {job.paused ? <Play /> : <Pause />}
                        </button>
                      )}
                      <button
                        className="iconButton"
                        title={tr('cancelJob')}
                        data-id="cancelJob"
                        onClick={() => cancelJob(job, run)}
                      >
                        <Trash2 />
                      </button>
                    </header>
                    <p>{job.body}</p>
                    <small>
                      {job.paused
                        ? tr('pause')
                        : [job.due ? tr('nextRun') + ' ' + fmt(job.due) : '', job.zone]
                            .filter(Boolean)
                            .join(' · ')}
                    </small>
                    <JobStatus job={job} data={data} run={run} hasRunNow />
                    <button
                      className="quietButton"
                      disabled={mismatch(job, data)}
                      data-id="now"
                      onClick={() => run('jobControl', { sid, id: job.id, mode: 'now' })}
                    >
                      <Play />
                      {tr('now')}
                    </button>
                  </article>
                )}
              />
            ) : (
              <p className="emptyCard">
                <CalendarOff />
                {tr('noJobs')}
              </p>
            )}
          </Group>
          {data.runs.length > 0 && (
            <Group title={tr('history')}>
              {data.runs.map((r, i) => (
                <div className="runItem" key={i}>
                  <StateMark
                    state={r.state === 'done' ? 'done' : r.state === 'running' ? 'running' : 'failed'}
                  />
                  <span className="grow">{fmt(r.slot)}</span>
                  <small>
                    {tr(r.state)}
                    {r.attempt > 0 && ' × ' + (r.attempt + 1)}
                  </small>
                </div>
              ))}
            </Group>
          )}
        </div>
      </div>
    </div>
  )
}
