import { useEffect, useRef, useState } from 'react'
import { placeOfBot } from '../../core/bots/bot'
import type { Request } from '../../shared/ipc'
import type { Kept, MemoryView, PlaceView } from '../../shared/knowledge'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { toast } from '../shell/toast'

type PlaceChange = Request<'place'>['command']
type OwnChange = Request<'memory'>['command']
/** Everything that is kept for one folder or for one bot, and how to change it. */
export function usePlace(run: Run, project: number, kept?: Kept, bot?: number) {
  const [view, set] = useState<PlaceView>()
  const latest = useRef(0)
  async function act(command: PlaceChange) {
    const n = ++latest.current
    const next = await run('place', bot ? { bot, command } : { project, command })
    // An earlier answer must not cover what a later change made of it.
    if (next && latest.current === n) set(next)
    return next
  }
  const state = [kept?.offered, kept?.memories, kept?.sources].join()
  useEffect(() => {
    if (project || bot) void act({ do: 'get' })
  }, [project, bot, state])
  const mine = bot ? view?.root === placeOfBot(bot) : view?.projects.includes(project)
  return { view: mine ? view : undefined, act }
}
export type Place = ReturnType<typeof usePlace>

/** Everything that is kept about the person, and how to change it. */
export function useOwn(run: Run, kept?: Kept) {
  const [view, set] = useState<MemoryView>()
  async function act(command: OwnChange) {
    const next = await run('memory', { command })
    if (next) set(next)
    if (next?.pushed) toast(tr('memoryPushed').replace('{n}', String(next.pushed)))
    return next
  }
  const state = [kept?.offeredOwn, kept?.own].join()
  useEffect(() => void act({ do: 'get' }), [state])
  return { view, act }
}
export type Own = ReturnType<typeof useOwn>

/** Forgetting takes effect at once, and one press takes it back. */
export async function forget(
  act: (command: { do: 'forget' | 'keep'; id: number }) => Promise<unknown>,
  id: number
) {
  if (await act({ do: 'forget', id }))
    toast(tr('forgotten'), { action: { label: tr('takeBack'), run: () => void act({ do: 'keep', id }) } })
}
