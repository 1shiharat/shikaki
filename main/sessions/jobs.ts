import { unrestricted } from '../../shared/catalog'
import type { Job, JobRun } from '../../shared/model'
import type { Store } from '../context'
import { inputs, type Payload } from '../../shared/ipc'
import { CronExpressionParser } from 'cron-parser'
function next(job: Pick<Job, 'expr' | 'zone' | 'kind'> & { due?: number }, now: number) {
  if (job.kind === 'once') {
    const date = Date.parse(job.expr)
    if (!/(Z|[+-]\d\d:\d\d)$/.test(job.expr) || !Number.isFinite(date)) throw Error('ISO 8601')
    return date > now ? date : null
  }
  if (job.kind === 'interval') {
    const ms = Number(job.expr) * 60000
    if (!Number.isSafeInteger(ms) || ms < 60000 || ms > 31536000000) throw Error('1…525600')
    return job.due ? job.due + (1 + Math.floor((now - job.due) / ms)) * ms : now + ms
  }
  if (job.expr.trim().split(/\s+/).length !== 5) throw Error('cron')
  return CronExpressionParser.parse(job.expr, { tz: job.zone, currentDate: new Date(now) })
    .next()
    .getTime()
}
function jobs(s: Store) {
  s.db.exec(
    `create table if not exists jobs(id integer primary key autoincrement,sid integer references threads(id),body text,kind text,expr text,zone text,catchup integer,due integer,provider text,model text)`
  )
  const columns = new Set(
    s.db
      .prepare('pragma table_info(jobs)')
      .all()
      .map((x) => x.name)
  )
  if (!columns.has('paused')) s.db.exec('alter table jobs add column paused integer default 0')
  if (!columns.has('effort')) s.db.exec('alter table jobs add column effort text')
  if (!columns.has('bot'))
    s.db.exec(
      `alter table jobs add column bot integer; alter table jobs add column name text default '';
       alter table jobs add column event text; alter table jobs add column words text default '';
       alter table jobs add column act integer default 0; alter table jobs add column offered integer default 0`
    )
  if (!columns.has('look')) s.db.exec('alter table jobs add column look integer default 0')
  function tick(now = Date.now(), idle: (job: Job) => boolean = () => false) {
    let changed = false
    for (const job of s.all<Job>('select * from jobs where paused=0 and due<=?', now)) {
      const due = next(job, now)
      const t = s.thread(job.sid)
      // A bot decides itself which AI it works with. While it rests, its hours pass.
      const other = job.bot
        ? !!s.get('select 1 from bots where id=? and paused=1', job.bot)
        : job.provider !== t.provider || job.model !== t.model
      const skip = (!job.catchup && now - job.due > 60000) || other || idle(job)
      s.transaction(() => {
        s.run(
          "insert or ignore into tasks(sid,body,files,state,job,slot) values(?,?,'[]',?,?,?)",
          job.sid,
          job.body,
          skip ? 'skipped' : 'queued',
          job.id,
          job.due
        )
        s.run('update jobs set due=? where id=?', due, job.id)
      })
      changed = true
    }
    return changed
  }
  function finish({ task, state }: import('./runner').Completion) {
    if (
      task.job &&
      !task.limited &&
      state === 'failed' &&
      task.attempt < 2 &&
      // Doing something twice may be worse than not doing it.
      s.get('select id from jobs where paused=0 and act=0 and id=?', task.job)
    )
      s.run(
        "insert or ignore into tasks(sid,body,files,state,job,slot,attempt,ready,cause) values(?,?,'[]','queued',?,?,?,?,?)",
        task.sid,
        task.body,
        task.job,
        task.slot,
        task.attempt + 1,
        Date.now() + 30000 * 2 ** task.attempt,
        task.cause ?? null
      )
  }
  const actions = {
    schedule: [
      inputs.schedule,
      (p: Payload<'schedule'>) => {
        const due = next(p, Date.now()),
          t = s.thread(p.sid)
        if (unrestricted(t.provider))
          throw Error('CLI cannot run scheduled tasks without read-only isolation')
        if (!due) throw Error('ISO 8601 > now')
        s.run(
          'insert into jobs(sid,body,kind,expr,zone,catchup,due,provider,model,effort) values(?,?,?,?,?,?,?,?,?,?)',
          p.sid,
          p.body,
          p.kind,
          p.expr,
          p.zone,
          +p.catchup,
          due,
          t.provider,
          t.model,
          t.effort
        )
        return true
      }
    ] as const,
    due: [
      inputs.due,
      (p: Payload<'due'>) => {
        const timestamps: number[] = []
        let now = Date.now()
        for (let i = 0; i < 3; i++) {
          const due = next(p, now)
          if (!due) break
          timestamps.push(due)
          now = due
        }
        return timestamps
      }
    ] as const,
    jobControl: [
      inputs.jobControl,
      (p: Payload<'jobControl'>) =>
        s.transaction(() => {
          const job = s.get<Job>('select * from jobs where id=? and sid=?', p.id, p.sid)
          if (!job) throw Error('Job')
          if (p.mode === 'now') {
            const t = s.thread(job.sid)
            if (job.provider !== t.provider || job.model !== t.model) throw Error('Model changed')
            if (s.get("select id from tasks where job=? and state in ('running','queued')", p.id))
              throw Error('Busy')
            s.run(
              "insert into tasks(sid,body,files,state,job,slot) values(?,?,'[]','queued',?,?)",
              job.sid,
              job.body,
              p.id,
              Date.now()
            )
          } else {
            s.run('update jobs set paused=? where id=?', Number(p.mode === 'pause'), p.id)
            if (p.mode === 'pause')
              s.run("update tasks set state='skipped' where job=? and state='queued'", p.id)
          }
        })
    ] as const,
    unschedule: [
      inputs.unschedule,
      (p: Payload<'unschedule'>) => {
        s.run('delete from jobs where id=?', p.id)
        s.run("delete from tasks where job=? and state='queued'", p.id)
      }
    ] as const
  }
  const history = (sid: number) => ({
    jobs: s.all<Job>(
      'select *, (select state from tasks where job=jobs.id order by id desc limit 1) as latest from jobs where sid=? and bot is null',
      sid
    ),
    runs: s.all<JobRun>(
      'select job,slot,state,attempt from tasks where job is not null and sid=? order by id desc limit 60',
      sid
    )
  })
  return { tick, finish, history, actions }
}
export { jobs, next }
