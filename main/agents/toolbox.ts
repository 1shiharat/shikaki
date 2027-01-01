import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { AgentTools, ToolReply } from '../../shared/model'

/** One thing an agent can do in Shikaki itself, and what it needs to know of the turn. */
type Tool<T extends z.ZodType, Call> = {
  name: string
  description: string
  input: T
  run: (input: z.output<T>, call: Call, step?: string) => ToolReply | Promise<ToolReply>
}
type Known<Call> = Tool<z.ZodType, Call>
export const maker =
  <Call>() =>
  <T extends z.ZodType>(x: Tool<T, Call>) =>
    x as unknown as Known<Call>
const versionOf = (list: unknown) =>
  createHash('sha256').update(JSON.stringify(list)).digest('hex').slice(0, 12)

export function toolbox<Call>(all: Known<Call>[], late = false) {
  const list = all.map(({ name, description, input }) => {
    const { $schema: _, ...inputSchema } = z.toJSONSchema(input, { io: 'input' })
    return { name, description, inputSchema, ...(late && { late }) }
  })
  const version = versionOf(list)
  return (call: Call): AgentTools => ({
    version,
    list,
    call: async (name, input, step) => {
      const found = all.find((x) => x.name === name)
      if (!found) throw Error('There is no such tool.')
      const parsed = found.input.safeParse(input)
      if (!parsed.success) throw Error(z.prettifyError(parsed.error))
      return found.run(parsed.data, call, step)
    }
  })
}
/** Several sets as one, for a conversation that has more than one reason to have tools. */
export function joined(sets: AgentTools[]): AgentTools {
  if (sets.length === 1) return sets[0]
  return {
    version: versionOf(sets.map((x) => x.version)),
    list: sets.flatMap((x) => x.list),
    call: async (name, input, step) => {
      const found = sets.find((x) => x.list.some((tool) => tool.name === name))
      if (!found) throw Error('There is no such tool.')
      return found.call(name, input, step)
    }
  }
}
