import fs from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { inputs, type Payload } from '../../shared/ipc'
import { guideMode, trial, type Guide } from '../../shared/guide'
import type { Store, Workspace } from '../context'
import { trustedRoot } from '../storage/trust'
import type { Completion } from './runner'
import { currentWork } from '../work/repository'
import { revise } from '../../core/work/model'
import { currentMembership } from '../organization/membership'
import { evaluate } from '../policy/evaluate'
import { available } from '../agents/offline'

function sample(s: Store) {
  const folder = fs.mkdtempSync(path.join(tmpdir(), 'Shikaki-'))
  fs.writeFileSync(
    path.join(folder, 'README.md'),
    '# Orbit\n\nA small library for converting minutes to hours.\n'
  )
  fs.writeFileSync(path.join(folder, 'hours.js'), 'export function hours(minutes) { return minutes / 60 }\n')
  return Number(s.project(fs.realpathSync(folder)))
}
const key = (sid: number) => 'tutorial:' + sid
const note = 'SHIKAKI-NOTES'
function filename(root: string) {
  for (let i = 1; i < 100; i++) {
    const file = note + (i === 1 ? '' : '-' + i) + '.md'
    if (!fs.lstatSync(path.join(root, file), { throwIfNoEntry: false })) return file
  }
  throw Error('File exists')
}
export function introduction(s: Store, guard: Workspace['guard']) {
  function mode(value: Guide['mode']) {
    s.set('guideMode', value)
    return true
  }
  function summary(sid: number): Guide {
    const value = s.load('guideMode', guideMode.optional()) ?? (sid ? 'hidden' : 'choose')
    const pending = s.load(key(sid), trial.optional())
    return { mode: value, trial: pending?.answer ? pending : undefined }
  }
  function start(p: Payload<'tutorial'>, enqueue: Workspace['r']['enqueue']) {
    const source = s.thread(p.sid)
    const root = trustedRoot(s, source.root)
    if (p.provider === 'offline' && !available()) throw Error('Offline engine')
    const files = fs
      .readdirSync(root, { withFileTypes: true })
      .filter(
        (f) =>
          !f.name.startsWith('.') && /^[\p{L}\p{N}_ .-]+$/u.test(f.name) && (f.isFile() || f.isDirectory())
      )
      .slice(0, 12)
      .map((f) => f.name.slice(0, 100) + (f.isDirectory() ? '/' : ''))
    const evidence = files.join(' · ') || '∅'
    const file = p.kind === 'read' ? '' : filename(root)
    const sid = Number(s.create(source.project, p.provider, p.request.slice(0, 80)))
    const chosen = s.read('ai.thread:' + p.provider + ':' + p.sid, '')
    if (chosen) s.set('ai.thread:' + p.provider + ':' + sid, chosen)
    s.set(key(sid), { sid, kind: p.kind, evidence, file, provider: p.provider })
    enqueue(
      sid,
      p.provider === 'local'
        ? '*'
        : 'Files: ' +
            JSON.stringify(files) +
            '\n' +
            p.request +
            '\nUse an exact file name from the list. Answer in the language of the request.'
    )
    return sid
  }
  function finish({ task, t, state, reply }: Completion) {
    const draft = s.load(key(t.id), trial.optional())
    if (!draft || draft.answer || task.job) return
    if (state !== 'done' || !reply.trim()) {
      s.set(key(t.id), null)
      return
    }
    const current = currentWork(s, t.id)
    if (current.state !== 'open' || current.revision !== 0) {
      s.set(key(t.id), null)
      return
    }
    const answer = reply.trim().slice(0, 3900)
    const evidence = revise(
      current,
      current.revision,
      { kind: 'evidence', item: { kind: 'testing', value: draft.evidence } },
      'local'
    )
    const review = revise(evidence, evidence.revision, { kind: 'review', result: answer }, 'local')
    s.transaction(() => {
      s.set('work:' + t.id, review)
      s.set(key(t.id), { ...draft, answer, revision: review.revision })
    })
  }
  function accept({ sid, revision }: Payload<'acceptGuide'>) {
    const item = s.load(key(sid), trial)
    const t = s.thread(sid),
      root = trustedRoot(s, t.root)
    const current = currentWork(s, sid)
    if (
      !item.answer ||
      item.sid !== sid ||
      item.revision !== revision ||
      item.provider !== t.provider ||
      current.state !== 'review' ||
      current.result !== item.answer.trim()
    )
      throw Error('File changed')
    guard(t, {})
    const org = currentMembership(s)
    const decision = evaluate(s, root, t.provider, t.model)
    if (!decision.allowed || decision.approvals.some((role) => role !== 'write' && role !== org?.access))
      throw Error('Policy')
    const next = revise(current, revision, { kind: 'approve' }, org?.person || 'local')
    if (item.file) {
      if (!/^SHIKAKI-NOTES(?:-\d+)?\.md$/.test(item.file)) throw Error('File')
      fs.writeFileSync(path.join(root, item.file), item.answer + '\n', { flag: 'wx', mode: 0o600 })
    }
    s.transaction(() => {
      s.set('revision:' + current.id + ':' + revision, current)
      s.set('work:' + sid, next)
      s.set(key(sid), null)
      mode('done')
    })
    return true
  }
  return {
    summary,
    finish,
    actions: (enqueue: Workspace['r']['enqueue']) => ({
      guide: [inputs.guide, (p: Payload<'guide'>) => mode(p.mode)] as const,
      sample: [inputs.sample, () => sample(s)] as const,
      tutorial: [inputs.tutorial, (p: Payload<'tutorial'>) => start(p, enqueue)] as const,
      acceptGuide: [inputs.acceptGuide, accept] as const
    })
  }
}
