import fs from 'node:fs'
import path from 'node:path'
import { briefFlow, endFlow, mergeFlow, type FlowRecord } from '../../core/work/flow'
import { inputs, type Payload } from '../../shared/ipc'
import type { ChatMessage, Events, InnerStep, SideNote, SideTask } from '../../shared/model'
import { flowTalk } from '../agents/records'
import type { Store } from '../context'
import type { Dialogues } from '../agents/residents'

const day = 86400000
/** How much of the work beside a conversation stays readable after it ended. */
const kept = { tasks: 60, days: 14, output: 8000, step: 20000, steps: 2000 }
type Row = Omit<SideTask, 'aside' | 'flow'> & {
  sid: number
  aside: number
  /** A workflow as a whole, and the little of it that a line shows. */
  flow: string | null
  brief: string | null
}

/** Remembers what agents run beside their answers: commands in the background and subagents. */
export function sideWork(s: Store, events: Events) {
  // Whatever ran when the app ended is gone with it.
  s.run("update beside set state='stopped',ended=coalesce(ended,started) where state='running'")
  s.run('delete from beside where started<?', Date.now() - kept.days * day)
  s.run(
    'delete from inner_steps where not exists (select 1 from beside b where b.sid=inner_steps.sid and b.tool=inner_steps.tool)'
  )
  const due = new Map<number, NodeJS.Timeout>()
  /** Subagents work in small steps. The window only needs to follow, not to see every one. */
  function refresh(sid: number) {
    if (due.has(sid)) return
    due.set(
      sid,
      setTimeout(() => {
        due.delete(sid)
        events('refresh', sid)
      }, 250)
    )
  }
  function task(sid: number, { flow: news, ...change }: SideNote) {
    const old = s.get<Row | undefined>('select * from beside where sid=? and id=?', sid, change.id)
    if (!old && !change.kind) return
    const next: Row = {
      sid,
      kind: 'command',
      title: '',
      tool: null,
      state: 'running',
      started: Date.now(),
      ended: null,
      summary: null,
      output: null,
      tokens: null,
      uses: 0,
      latest: null,
      flow: null,
      brief: null,
      ...old,
      ...(Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined)) as { id: string }),
      aside: +!!(change.aside ?? old?.aside)
    }
    // A late note about the beginning must not bring back what already ended.
    if (old && old.state !== 'running') next.state = old.state
    if (next.state !== 'running') next.ended ??= Date.now()
    if (next.kind === 'flow' && (news || next.state !== 'running')) {
      const known = next.flow ? (JSON.parse(next.flow) as FlowRecord) : undefined
      let flow = mergeFlow(known, news ?? {})
      if (next.state !== 'running') flow = endFlow(flow)
      next.flow = JSON.stringify(flow)
      next.brief = JSON.stringify(briefFlow(flow))
    }
    s.run(
      `insert or replace into beside(sid,id,kind,title,tool,aside,state,started,ended,summary,output,tokens,uses,latest,flow,brief)
        values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      sid,
      next.id,
      next.kind,
      next.title.slice(0, 300),
      next.tool,
      next.aside,
      next.state,
      next.started,
      next.ended,
      next.summary?.slice(0, kept.output) ?? null,
      (next.kind === 'command' && next.output?.slice(-kept.output)) || null,
      next.tokens,
      next.uses,
      next.latest,
      next.flow,
      next.brief
    )
    if (!old)
      s.run(
        `delete from beside where sid=? and state<>'running' and id not in
          (select id from beside where sid=? order by started desc limit ?)`,
        sid,
        sid,
        kept.tasks
      )
    refresh(sid)
  }
  function step(sid: number, { tool, role, body, key }: InnerStep) {
    const old =
      key &&
      s.get<{ id: number; body: string } | undefined>(
        'select id,body from inner_steps where sid=? and tool=? and key=?',
        sid,
        tool,
        key
      )
    if (old) {
      const { output, status } = JSON.parse(body) as { output?: string; status?: string }
      s.run(
        'update inner_steps set body=? where id=?',
        JSON.stringify({ ...JSON.parse(old.body), output: output?.slice(0, kept.step), status }),
        old.id
      )
      return refresh(sid)
    }
    const count = s.get<{ n: number }>(
      'select count(*) n from inner_steps where sid=? and tool=?',
      sid,
      tool
    ).n
    if (count >= kept.steps) return
    s.run(
      'insert into inner_steps(sid,tool,key,role,body,created) values(?,?,?,?,?,?)',
      sid,
      tool,
      key ?? null,
      role,
      role === 'tool' ? body : body.slice(0, kept.step),
      Date.now()
    )
    if (role === 'tool')
      s.run('update beside set uses=uses+1,latest=? where sid=? and tool=?', brief(body), sid, tool)
    refresh(sid)
  }
  /** Everything an agent ran ends with it, and what an answer waited for ends with the answer. */
  function ended(sid: number, state = 'stopped', aside = 1) {
    if (aside)
      for (const { id } of s.all<{ id: string }>(
        "select id from beside where sid=? and state='running' and kind='flow'",
        sid
      ))
        task(sid, { id, state: 'stopped' })
    const { changes } = s.run(
      "update beside set state=?,ended=? where sid=? and state='running' and aside<=?",
      state,
      Date.now(),
      sid,
      aside
    )
    if (changes) refresh(sid)
  }
  const list = (sid: number) =>
    s
      .all<Row>(
        `select id,kind,title,tool,aside,state,started,ended,summary,tokens,uses,latest,brief from beside
          where sid=? order by started`,
        sid
      )
      .map(({ brief, ...x }): SideTask => ({
        ...x,
        aside: !!x.aside,
        flow: brief ? JSON.parse(brief) : null
      }))
  function flow(sid: number, id: string): FlowRecord {
    const found = s.get<{ flow: string | null; state: string } | undefined>(
      'select flow,state from beside where sid=? and id=?',
      sid,
      id
    )
    if (!found?.flow) throw Error('Not found')
    const whole = JSON.parse(found.flow)
    // The app may have closed in the middle of it.
    return found.state === 'running' ? whole : endFlow(whole)
  }
  return {
    task,
    step,
    ended: (sid: number) => ended(sid),
    settled: (sid: number, state: 'done' | 'stopped') => ended(sid, state, 0),
    list,
    actions: (live: Pick<Dialogues, 'endTask' | 'output'>) => ({
      sideTask: [
        inputs.sideTask,
        async ({ sid, id, action }: Payload<'sideTask'>) => {
          if (action === 'stop') {
            if (!(await live.endTask(sid, id))) task(sid, { id, state: 'stopped' })
            return ''
          }
          const stored = s.get<{ output: string | null } | undefined>(
            'select output from beside where sid=? and id=?',
            sid,
            id
          )
          return stored?.output ?? (await live.output(sid, id)) ?? ''
        }
      ] as const,
      sideFlow: [
        inputs.sideFlow,
        ({ sid, id }: Payload<'sideFlow'>) => {
          const { place: _, ...rest } = flow(sid, id)
          return rest
        }
      ] as const,
      flowAgent: [
        inputs.flowAgent,
        async ({ sid, id, index }: Payload<'flowAgent'>) => {
          const { place, agents } = flow(sid, id)
          const agent = agents.find((x) => x.index === index)
          if (!place || !agent?.id) return []
          return (await flowTalk(place, agent.id)).map((m, i): ChatMessage => ({
            ...m,
            id: i + 1,
            sid,
            provider: null,
            usage: null
          }))
        }
      ] as const,
      keepFlow: [
        inputs.keepFlow,
        async ({ sid, id }: Payload<'keepFlow'>) => {
          const { name, script } = flow(sid, id)
          if (!script) throw Error('Not found')
          return keepScript(s.thread(sid).root, name, script)
        }
      ] as const,
      innerSteps: [
        inputs.innerSteps,
        ({ sid, tool }: Payload<'innerSteps'>) =>
          s.all<ChatMessage>(
            `select id,sid,role,body,null provider,created,null usage from inner_steps
              where sid=? and tool=? order by id`,
            sid,
            tool
          )
      ] as const
    })
  }
}
/** The step itself without what it wrote or read, so that a line can name it. */
function brief(body: string) {
  const { name, type, command, input } = JSON.parse(body) as {
    name?: string
    type?: string
    command?: string
    input?: Record<string, unknown>
  }
  const short = Object.entries(input ?? {}).flatMap(([k, v]) =>
    typeof v === 'string' && v.length < 400 ? [[k, v.slice(0, 200)]] : []
  )
  return JSON.stringify({
    name,
    type,
    command: command?.slice(0, 400),
    input: Object.fromEntries(short.slice(0, 6))
  })
}
/** Writes the script where Claude Code looks for the workflows of a folder. */
async function keepScript(root: string, name: string, script: string) {
  const base = await fs.promises.realpath(root)
  const dir = path.join(base, '.claude', 'workflows')
  await fs.promises.mkdir(dir, { recursive: true })
  if ((await fs.promises.realpath(dir)) !== dir) throw Error('Outside')
  const plain =
    name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '') || 'workflow'
  for (let n = 1; n < 100; n++) {
    const file = path.join(dir, plain.slice(0, 80) + (n > 1 ? '-' + n : '') + '.js')
    try {
      await fs.promises.writeFile(file, script, { flag: 'wx' })
      return { file: path.relative(base, file), fresh: true }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      if ((await fs.promises.readFile(file, 'utf8')) === script)
        return { file: path.relative(base, file), fresh: false }
    }
  }
  throw Error('Too many')
}
