import { z } from 'zod'
import type { open } from '../storage/store'

const key = 'lastAI'
const choice = z.object({ provider: z.string(), model: z.string(), effort: z.string() })
export type Choice = z.infer<typeof choice>
const favorites = ['claude', 'codex']
/** What a conversation has while no AI is connected. */
const nothing: Choice = { provider: 'local', model: '', effort: '' }

/** Which AI a new conversation starts with: the one used last, or else the best one that is ready. */
export function firstAI(s: ReturnType<typeof open>, ready: () => string[]) {
  function pick(): Choice {
    const usable = ready().filter((x) => x !== nothing.provider)
    const last = s.load(key, choice.optional().catch(undefined))
    if (last && usable.includes(last.provider)) return last
    const provider = favorites.find((x) => usable.includes(x)) ?? usable[0]
    return provider ? { ...nothing, provider } : nothing
  }
  return {
    pick,
    remember({ provider, model, effort }: Choice) {
      if (provider !== nothing.provider) s.set(key, { provider, model, effort })
    },
    /** Conversations from before any AI was connected go on with the one that is there now. */
    refresh(sid?: number) {
      const { provider, model, effort } = pick()
      if (provider === nothing.provider) return
      s.run(
        `update threads set provider=?,model=?,effort=? where provider='local' and (? is null or id=?)
          and not exists(select 1 from tasks where sid=threads.id)`,
        provider,
        model,
        effort,
        sid ?? null,
        sid ?? null
      )
    }
  }
}
