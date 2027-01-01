import { trustedRoot } from '../storage/trust'
import { createHash } from 'node:crypto'
import { attribution, includesRange, type TraceResult } from '../../core/provenance/trace'
import { run } from '../git/git'
import type { Store } from '../context'
import { currentWork } from '../work/repository'
import type { Payload } from '../../shared/ipc'
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export async function provenance(store: Store, { sid, trace }: Payload<'provenance'>): Promise<TraceResult> {
  const { path, start, end } = trace
  const git = (...args: string[]) =>
    run(trustedRoot(store, store.thread(sid).root), 'git', ['--no-pager', ...args])
  const notes = ['notes', '--ref=shikaki']
  if (trace.action === 'lookup') {
    let blame
    try {
      blame = await git(
        'blame',
        '--no-textconv',
        '--line-porcelain',
        '-L',
        start + ',' + start,
        'HEAD',
        '--',
        path
      )
    } catch {
      return { status: 'unknown' }
    }
    const [commit, original] = blame.split(' ')
    const file = blame.match(/^filename (.+)$/m)?.[1] || path
    let content
    try {
      content = await git(...notes, 'show', commit)
    } catch {
      return { status: 'unknown' }
    }
    try {
      let found: TraceResult = { status: 'unknown' }
      for (const line of content.trim().split(/\n+/)) {
        const note = JSON.parse(line)
        const record = attribution.parse(note.record)
        if (record.commit !== commit || digest(record) !== note.digest) return { status: 'invalid' }
        if (
          (record.path === file || record.path === path) &&
          record.start <= Number(original) &&
          Number(original) <= record.end
        )
          found = { status: 'check', record, digest: note.digest }
      }
      return found
    } catch {
      return { status: 'invalid' }
    }
  }
  const item = currentWork(store, sid)
  if (item.state !== 'done') throw Error('Policy')
  const commit = (await git('rev-parse', '--verify', 'HEAD')).trim()
  const diff = await git(
    'diff-tree',
    '--root',
    '--no-commit-id',
    '--no-ext-diff',
    '--no-textconv',
    '-U0',
    commit,
    '--',
    path
  )
  if (!includesRange(diff, start, end)) throw Error('File changed')
  const record = attribution.parse({
    version: 1,
    work: item.id,
    revision: item.revision,
    commit,
    path,
    start,
    end,
    requester: item.requester,
    agent: item.agent,
    model: item.model || null,
    policy: item.policy || null,
    playbook: item.playbook || null,
    skill: item.skill || null,
    tests: item.evidence.filter((e) => e.kind === 'testing').map((e) => e.value),
    approver: item.approver
  })
  const hash = digest(record)
  if (trace.action === 'preview') return { status: 'preview', record, digest: hash }
  if (trace.expected !== hash) throw Error('File changed')
  await run(trustedRoot(store, store.thread(sid).root), 'git', [...notes, 'append', '-F', '-', commit], {
    input: JSON.stringify({ record, digest: hash }) + '\n'
  })
  return { status: 'saved', record, digest: hash }
}
