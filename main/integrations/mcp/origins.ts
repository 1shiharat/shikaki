import { Trouble } from '../../../shared/integrations/problems'
import { isWriter, nowhere, type words } from '../../agents/words'
import type { serverBook } from '../../agents/servers'
import type { Store } from '../../context'
import type { connections } from '../accounts'
import { extractor } from './extract'
import { feeds } from './feeds'
import { pool } from './pool'
import { mayUse } from './rules'

type Book = Pick<ReturnType<typeof serverBook>, 'pick'>
/** Everything that reads from servers of tools: the sessions, the feeds, and one way to both kinds of letters. */
export function origins(
  s: Store,
  book: Book,
  services: Pick<ReturnType<typeof connections>, 'list' | 'account' | 'read' | 'send'>,
  ask: ReturnType<typeof words>,
  timing?: Parameters<typeof pool>[1]
) {
  const servers = pool(book.pick, timing)
  const may = (name: string) => mayUse(s, name)
  const extract = extractor(async (reader, system, body) => {
    const writer = isWriter(reader.provider)
    const { text, report } = await ask(nowhere(reader), {
      system,
      body: writer ? body : system + '\n\n' + body,
      alone: true,
      most: 200000
    }).catch((error: unknown) => {
      throw error instanceof Error && error.message.startsWith('Policy') ? new Trouble('rules') : error
    })
    report()
    return text
  })
  const tools = feeds(s, book.pick, servers, { may, extract })
  return {
    servers,
    feeds: tools,
    may,
    extract,
    /** The inbox does not have to know which kind a letter came from. */
    links: {
      list: () => [...services.list(), ...tools.list()],
      account: (id: string) => (tools.has(id) ? tools.account(id) : services.account(id)),
      read: (id: string) => (tools.has(id) ? tools.read(id) : services.read(id)),
      send: services.send,
      settle: tools.settle
    },
    /** The ledger has changed: what it no longer has ends, and what waited for it may try again. */
    changed() {
      servers.sweep()
      tools.wake()
    }
  }
}
