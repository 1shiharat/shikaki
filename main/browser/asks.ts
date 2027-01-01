import { randomUUID } from 'node:crypto'
import type { Events } from '../../shared/model'
import type { PageAnswer, PageAsk, PageAt } from '../../shared/browser'

/** Signing in often ends with a few pages in a row. The question about it stays that long. */
const SETTLING = 10000

type Question = PageAsk extends infer A ? (A extends PageAsk ? Omit<A, 'id' | 'sid' | 'page'> : never) : never
/** Questions of pages to the person. Each page asks one at a time, so that nothing piles up. */
export function pageAsks(events: Events) {
  const open = new Map<string, { ask: PageAsk; began: number; done: (answer?: PageAnswer) => void }>()
  const of = ({ sid, page }: PageAt) =>
    [...open.values()].filter((x) => x.ask.sid === sid && x.ask.page === page)
  return {
    of: (at: PageAt) => of(at).map((x) => x.ask),
    /** Without an answer the page went away or something newer took its place. */
    ask: (at: PageAt, question: Question) =>
      new Promise<PageAnswer | undefined>((resolve) => {
        for (const old of of(at)) if (old.ask.kind === question.kind) old.done()
        const ask = { ...question, id: randomUUID(), sid: at.sid, page: at.page } as PageAsk
        open.set(ask.id, {
          ask,
          began: Date.now(),
          done: (answer) => {
            if (!open.delete(ask.id)) return
            events('pageAskOver', ask.id)
            resolve(answer)
          }
        })
        events('pageAsk', ask)
      }),
    answer: (id: string, answer: PageAnswer) => open.get(id)?.done(answer),
    /** The page goes on to this site. */
    leave: (at: PageAt, site: string) => {
      for (const { ask, began, done } of of(at))
        if (ask.kind !== 'keep' || (Date.now() - began > SETTLING && ask.site !== site)) done()
    },
    /** Questions of a page that is gone. */
    drop: (at: PageAt) => of(at).forEach((x) => x.done())
  }
}
