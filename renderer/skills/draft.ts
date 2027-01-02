import { useMemo, useRef, useState } from 'react'
import { changesOf, inOrder } from '../../core/skills/merge'
import type { SkillEntry } from '../../core/skills/paths'
import { addFiles, carryOver, moveFiles, restoreFile, type Draft } from '../../core/skills/tree'
import type { SkillFile } from '../../shared/skills'
import { explain } from '../shell/useStudio'
import { toast } from '../shell/toast'

/** What was read once stays the same, because a file is known by what is in it. */
const known = new Map<string, Promise<SkillFile>>()
const most = 300
export function readFile({ hash, path }: Pick<SkillEntry, 'hash' | 'path'>) {
  const key = hash + ' ' + path
  const old = known.get(key)
  if (old) return old
  const read = window.shikaki.call('skills', { do: 'file', hash, path }).then((x) => x.file ?? { size: 0 })
  known.set(key, read)
  read.catch(() => known.delete(key))
  if (known.size > most) known.delete(known.keys().next().value!)
  return read
}
export const textOf = async (x?: Draft) =>
  !x ? undefined : 'text' in x ? x.text : (await readFile(x).catch(() => undefined))?.text

/** Words that were written now have no name of their own yet, so they only differ from everything else. */
const asEntry = (x: Draft): SkillEntry =>
  'text' in x ? { path: x.path, hash: 'now ' + x.path, size: x.text.length, program: x.program } : x

/** The files of a skill while they are worked on. Nothing is kept before the person saves. */
export function useDraft(first: SkillEntry[]) {
  const [{ saved, files }, show] = useState<{ saved: SkillEntry[]; files: Draft[] }>({
    saved: first,
    files: first
  })
  // Reading a folder takes a while, and the person goes on writing. What is done afterwards has to see that.
  const now = useRef({ saved, files })
  const changes = useMemo(() => changesOf(saved, files.map(asEntry)), [saved, files])
  const put = (next?: Draft[], kept = now.current.saved) => {
    if (!next) return false
    now.current = { saved: kept, files: inOrder(next) }
    show(now.current)
    return true
  }
  /** Does it if the names allow it, and says why if they do not. */
  const attempt = <T>(work: () => T): T | undefined => {
    try {
      return work()
    } catch (e) {
      toast(explain(String(e)), { kind: 'error' })
      return
    }
  }
  const change = (path: string, to: (x: Draft, was?: SkillEntry) => Draft) => {
    const { saved, files } = now.current
    const was = saved.find((x) => x.path === path)
    put(files.map((x) => (x.path === path ? to(x, was) : x)))
  }
  return {
    saved,
    files,
    changes,
    /** The files as they are this moment, also for what was begun a while ago. */
    latest: () => now.current.files,
    /** Written here and not kept anywhere yet. */
    unsaved: (paths?: string[]) =>
      now.current.files.filter((x) => 'text' in x && (!paths || paths.includes(x.path))).map((x) => x.path),
    exchange: (next: Draft[]) => put(next),
    /** Goes back behind a step, without what was done since. */
    undo: (before: Draft[], after: Draft[]) => put(carryOver(now.current.files, after, before)),
    /** Another version is the kept one now. What was sent became that version, and the rest goes on. */
    rebase: (entries: SkillEntry[], sent: Draft[] = now.current.saved) =>
      put(carryOver(now.current.files, sent, entries), entries),
    write: (path: string, text: string, original?: string) =>
      change(path, (x, was) =>
        // Typed back to what it was, it is no change any more.
        was && text === original && was.program === x.program ? was : { path, text, program: x.program }
      ),
    create: (path: string, text = '') =>
      put(attempt(() => moveFiles([...now.current.files, { path: '\n', text, program: false }], '\n', path))),
    move: (from: string, to: string) => put(attempt(() => moveFiles(now.current.files, from, to))),
    program: (path: string, program: boolean) =>
      change(path, (x, was) =>
        was && !('text' in x) && was.hash === x.hash && was.program === program ? was : { ...x, program }
      ),
    /** What adding them would lead to. */
    added: (fresh: Draft[], folder: string) => attempt(() => addFiles(now.current.files, fresh, folder)),
    restore: (path: string, from?: string) =>
      put(attempt(() => restoreFile<Draft>(now.current.saved, now.current.files, path, from)))
  }
}
export type DraftState = ReturnType<typeof useDraft>
