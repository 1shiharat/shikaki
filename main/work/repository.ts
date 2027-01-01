import { trustedRoot } from '../storage/trust'
import { artifact } from '../../core/work/handoff'
import { z } from 'zod'
import { currentMembership } from '../organization/membership'
import { evaluate } from '../policy/evaluate'
import type { Store } from '../context'
import type { Thread } from '../../shared/model'
import { inputs, type Payload } from '../../shared/ipc'
import { work, revise, type Work } from '../../core/work/model'
import { createHash } from 'node:crypto'

export function createWork(s: Pick<Store, 'set'>, sid: number, provider: string, title: string) {
  const record: Work = {
    id: crypto.randomUUID(),
    request: title,
    owner: 'local',
    requester: 'local',
    revision: 0,
    state: 'open',
    agent: provider,
    model: '',
    playbook: '',
    policy: '',
    approver: '',
    result: '',
    links: [{ kind: 'conversation', ref: String(sid) }],
    evidence: []
  }
  s.set('work:' + sid, record)
}
export function currentWork(s: Store, sid: number): Work {
  const thread = s.thread(sid)
  if (!thread) throw Error('Missing session')
  const key = 'work:' + sid
  let data = s.read(key)
  if (!data) {
    createWork(s, sid, thread.provider, thread.title)
    data = s.read(key)
  }
  const item = work.parse(data)
  if (!item.request) item.request = thread.title
  return item
}
export function recordRun(s: Store, thread: Thread, policy: object) {
  const item = currentWork(s, thread.id)
  if (item.state !== 'open') return
  item.agent = thread.provider
  item.model = thread.model
  item.policy = createHash('sha256').update(JSON.stringify(policy)).digest('hex')
  const context = (currentMembership(s)?.org || 'personal') + ':' + thread.id
  item.playbook = s.read('playbook:' + context, '')
  item.skill = s.read('skill:' + context, '')
  s.set('work:' + thread.id, item)
}
export function workActions(s: Store) {
  return {
    artifacts: [
      inputs.artifacts,
      ({ sid, id, version, save, receipt }: Payload<'artifacts'>) => {
        trustedRoot(s, s.thread(sid).root)
        const key = 'artifacts:' + sid
        const entries = s.load(
          key,
          artifact.omit({ body: true }).extend({ id: z.string().uuid() }).array().default([])
        )
        const membership = receipt && currentMembership(s)
        if (receipt && (!membership || !membership.self || id || version || !save))
          throw Error('Invalid receipt')
        const stamp = membership ? [key, 'receipt', membership.org, membership.self, receipt].join(':') : ''
        const existing = stamp && s.read(stamp, '')
        if (existing) {
          const match = entries.find((x) => x.id === existing)
          if (!match) throw Error('Missing document')
          const document = artifact.parse(s.read(key + ':' + existing + ':' + match.version))
          return { list: entries, document: { ...document, id: existing } }
        }
        const entry = entries.find((x) => x.id === id)
        if (id && !entry) throw Error('Missing document')
        if (save) {
          if (entry && entry.version !== save.version) throw Error('Stale version')
          if (!entry && entries.length >= 200) throw Error('Document limit')
          const next = { ...save, version: (entry?.version ?? 0) + 1 }
          const meta = {
            id: id ?? crypto.randomUUID(),
            title: next.title,
            language: next.language,
            version: next.version
          }
          const list = [meta, ...entries.filter((x) => x.id !== id)]
          s.transaction(() => {
            s.set(key + ':' + meta.id + ':' + meta.version, next)
            if (stamp) s.set(stamp, meta.id)
            s.set(key, list)
          })
          return { list, document: { ...next, id: meta.id } }
        }
        if (!entry) return { list: entries }
        const document = artifact.parse(s.read(key + ':' + id + ':' + (version ?? entry.version)))
        return { list: entries, document: { ...document, id: entry.id } }
      }
    ] as const,
    transfer: [
      inputs.transfer,
      ({ sid, packet, draft }: Payload<'transfer'>) => {
        const source = s.thread(sid)
        const existing = s.read('received:' + packet.id, 0)
        if (existing) {
          s.set('active', existing)
          return existing
        }
        // A packet can seed a draft but cannot choose an executable or trigger a run.
        const next = s.create(source.project, source.provider, packet.goal.slice(0, 90))
        const item = currentWork(s, next)
        s.set('work:' + next, {
          ...item,
          request: packet.goal,
          requester: packet.from,
          owner: 'local',
          evidence: packet.evidence ?? [],
          links: [
            ...item.links,
            { kind: 'conversation', ref: packet.work },
            { kind: 'conversation', ref: packet.id }
          ]
        })
        s.set('draft:' + next, draft || JSON.stringify(packet, null, 2))
        s.set('received:' + packet.id, next)
        return next
      }
    ] as const,
    workItem: [
      inputs.workItem,
      ({ sid }: Payload<'workItem'>) => {
        const item = currentWork(s, sid)
        const schedules = s
          .all<{ id: number }>('select id from jobs where sid=?', sid)
          .map((row) => ({ kind: 'schedule' as const, ref: String(row.id) }))
        return { ...item, links: [...item.links, { kind: 'tree', ref: s.thread(sid).root }, ...schedules] }
      }
    ] as const,
    reviseWork: [
      inputs.reviseWork,
      ({ sid, revision, action }: Payload<'reviseWork'>) => {
        const current = currentWork(s, sid)
        const org = currentMembership(s)
        const thread = s.thread(sid)
        const approvals = evaluate(s, thread.root, thread.provider, thread.model).approvals
        if (action.kind === 'approve' && approvals.some((role) => role !== 'write' && role !== org?.access))
          throw Error('Policy')
        const next = revise(current, revision, action, org?.person || 'local')
        s.transaction(() => {
          s.set('revision:' + current.id + ':' + revision, current)
          s.set('work:' + sid, next)
        })
        return next
      }
    ] as const
  }
}
