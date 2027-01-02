import { z } from 'zod'
import type { ServerPlan } from '../../../core/agents/servers'
import { serverTool, type ServerTool } from '../../../core/agents/tools'
import type { Reply } from '../../../core/inbox/reading'
import { Trouble } from '../../../shared/integrations/problems'
import { wireOf, type Wire } from './wires'

/** How long one answer may take. A program may first have to be downloaded, so its start gets more. */
export const patience = { answer: 30000, start: 90000 }
const answer = z.object({
  id: z.union([z.number(), z.string()]),
  result: z.unknown().optional(),
  error: z.object({ code: z.number().optional(), message: z.string().default('') }).optional()
})
const request = z.object({ id: z.union([z.number(), z.string()]), method: z.string() })
const page = z.object({ tools: z.array(z.unknown()).max(2000), nextCursor: z.string().optional() })
const reply = z.object({
  isError: z.boolean().optional(),
  structuredContent: z.unknown().optional(),
  content: z
    .array(z.object({ type: z.string().optional(), text: z.string().optional() }))
    .max(5000)
    .optional()
})
export type Session = ReturnType<typeof session>

/** One conversation with a server of tools. It only asks: a request of the server itself is refused. */
export function session(plan: ServerPlan, limits = patience) {
  const waiting = new Map<number | string, { done: (value: unknown) => void; fail: (why: Error) => void }>()
  let wire: Wire | undefined
  let ended: Error | undefined
  let last = 0
  function lost(why: Error) {
    ended ??= why
    for (const { fail } of waiting.values()) fail(ended)
    waiting.clear()
    void wire?.close()
  }
  function message(value: unknown) {
    const asked = request.safeParse(value)
    if (asked.success) {
      const { id, method } = asked.data
      const back =
        method === 'ping' ? { result: {} } : { error: { code: -32601, message: 'Method not found' } }
      void wire?.send({ jsonrpc: '2.0', id, ...back }, AbortSignal.timeout(5000)).catch(() => undefined)
      return
    }
    const heard = answer.safeParse(value)
    const open = heard.success && waiting.get(heard.data.id)
    if (!open) return
    waiting.delete(heard.data.id)
    if (heard.data.error) open.fail(new Trouble('toolFailed', heard.data.error.message))
    else open.done(heard.data.result)
  }
  async function ask(method: string, params: object, time = limits.answer): Promise<unknown> {
    if (ended || !wire) throw ended ?? new Trouble('serverStopped')
    const id = ++last
    const stop = new AbortController()
    let timer: NodeJS.Timeout | undefined
    try {
      return await new Promise((done, fail) => {
        waiting.set(id, { done, fail })
        timer = setTimeout(() => {
          // Whatever else it does now, its answer would come too late to be told from the next one.
          lost(new Trouble('slow'))
        }, time)
        wire!.send({ jsonrpc: '2.0', id, method, params }, stop.signal).then(
          () => {
            if (wire?.settles && waiting.has(id)) fail(new Trouble('unreadable'))
          },
          (error: Error) => {
            if (error instanceof Trouble && error.problem === 'large') lost(error)
            fail(ended ?? error)
          }
        )
      })
    } finally {
      clearTimeout(timer)
      waiting.delete(id)
      stop.abort()
    }
  }
  const ready = (async () => {
    wire = wireOf(plan, { message, lost })
    await ask(
      'initialize',
      {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'Shikaki', version: '1' }
      },
      plan.kind === 'program' ? limits.start : limits.answer
    )
    await wire.send(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      AbortSignal.timeout(limits.answer)
    )
  })()
  ready.catch((error: Error) => lost(error))
  return {
    ready,
    over: () => !!ended,
    async tools(): Promise<ServerTool[]> {
      await ready
      const all: ServerTool[] = []
      let cursor: string | undefined
      for (let round = 0; round < 20; round++) {
        const part = page.safeParse(await ask('tools/list', cursor ? { cursor } : {}))
        if (!part.success) throw new Trouble('unreadable')
        // One that is described wrongly does not hide the others.
        for (const tool of part.data.tools) {
          const known = serverTool.safeParse(tool)
          if (known.success) all.push(known.data)
        }
        cursor = part.data.nextCursor
        if (!cursor) break
      }
      return all
    },
    async call(name: string, args: object): Promise<Reply> {
      await ready
      const heard = reply.safeParse(await ask('tools/call', { name, arguments: args }))
      if (!heard.success) throw new Trouble('unreadable')
      if (heard.data.isError)
        throw new Trouble('toolFailed', (heard.data.content ?? []).map((x) => x.text ?? '').join('\n'))
      return heard.data
    },
    async close() {
      lost(new Trouble('serverStopped'))
      await wire?.close()
    }
  }
}
