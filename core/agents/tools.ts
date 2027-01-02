import { z } from 'zod'

/** One tool as a server describes it. What it says of itself is data, never an instruction. */
export const serverTool = z.object({
  name: z.string().min(1).max(200),
  title: z.string().optional(),
  description: z.string().optional(),
  inputSchema: z.record(z.string(), z.unknown()).default({}),
  annotations: z
    .object({
      title: z.string().optional(),
      readOnlyHint: z.boolean().optional(),
      destructiveHint: z.boolean().optional()
    })
    .optional()
})
export type ServerTool = z.output<typeof serverTool>
export type Mark = 'reads' | 'unmarked' | 'writes'

/** Whatever speaks for changing something wins over what speaks for reading. */
export function markOf({ annotations: a }: Pick<ServerTool, 'annotations'>): Mark {
  if (a?.destructiveHint === true || a?.readOnlyHint === false) return 'writes'
  return a?.readOnlyHint ? 'reads' : 'unmarked'
}
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const prose = ['description', 'title', 'examples', '$comment']
/** The same text for the same form, whatever the order of its parts and the words that explain it. */
export function shapeText(schema: unknown): string {
  const plain = (value: unknown, names: boolean): unknown => {
    if (Array.isArray(value)) return value.map((x) => plain(x, false))
    if (!record(value)) return value
    return Object.keys(value)
      .filter((key) => names || !prose.includes(key))
      .sort()
      .map((key) => [key, plain(value[key], key === 'properties' && !names)])
  }
  return JSON.stringify(plain(schema, false))
}

export type Ask = {
  name: string
  kind: 'text' | 'number' | 'switch' | 'choice' | 'other'
  choices: string[]
  required: boolean
  help: string
  preset?: unknown
}
/** The questions a tool asks, for a form and for a first look at whether anything is missing. */
export function asksOf(tool: Pick<ServerTool, 'inputSchema'>): Ask[] {
  const { properties, required } = tool.inputSchema
  const needed = Array.isArray(required) ? required : []
  return Object.entries(record(properties) ? properties : {})
    .map(([name, value]): Ask => {
      const given = record(value) ? value : {}
      // An optional value is often written as "this or nothing".
      const options = [given.anyOf, given.oneOf].find(Array.isArray)?.filter(record) ?? []
      const x = { ...options.find((option) => option.type !== 'null'), ...given }
      const types = [x.type].flat()
      const choices = Array.isArray(x.enum) ? x.enum.filter((y) => typeof y === 'string') : []
      const kind = choices.length
        ? 'choice'
        : types.includes('string')
          ? 'text'
          : types.includes('integer') || types.includes('number')
            ? 'number'
            : types.includes('boolean')
              ? 'switch'
              : 'other'
      return {
        name,
        kind,
        choices,
        required: needed.includes(name),
        help: typeof x.description === 'string' ? x.description : '',
        preset: x.default
      }
    })
    .sort((a, b) => Number(b.required) - Number(a.required))
}
