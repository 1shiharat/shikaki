import { z } from 'zod'

const name = z
  .string()
  .trim()
  .min(1)
  .max(100)
  // Names that every system can hold, and that never lead somewhere else.
  .regex(/^(?![.\s-])[^\\/:*?"<>|\x00-\x1f]*[^\\/:*?"<>|\x00-\x1f.\s]$/)
/** An address of a repository. Anything that Git would take for an option or a program is none. */
export const cloneUrl = z
  .string()
  .trim()
  .max(2000)
  .regex(/^(?:https:\/\/[^\s@/]+\/\S+|ssh:\/\/[^\s-]\S*\/\S+|[\w.-]+@[\w][\w.-]*:(?!\/\/)\S+)$/)
export const gatherCommand = z.discriminatedUnion('do', [
  /** In which folder new ones are put. */
  z.strictObject({ do: z.literal('where') }),
  z.strictObject({ do: z.literal('choose') }),
  z.strictObject({ do: z.literal('clone'), url: cloneUrl, name: name.optional() }),
  z.strictObject({ do: z.literal('stop') }),
  z.strictObject({ do: z.literal('make'), name, git: z.boolean() }),
  /** Finds the repositories inside a folder, to add several at once. */
  z.strictObject({ do: z.literal('look') }),
  z.strictObject({ do: z.literal('add'), picked: z.array(z.number().int().min(0)).min(1).max(300) }),
  z.strictObject({ do: z.literal('dropped'), paths: z.array(z.string().max(4096)).min(1).max(50) })
])
export const newName = name
export type Gathered = {
  parent?: string
  sid?: number
  inside?: string
  more?: boolean
  found?: { name: string; place: string; known: boolean }[]
}
/** How far a copy is. Nothing once it is over. */
export type CloneState = { url: string; step: 'get' | 'set'; part: number } | null
/** The folder Git would choose for an address. */
export const cloneName = (url: string) =>
  (
    url
      .trim()
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '')
      .replace(/\.git$/i, '')
      .split(/[/:]/)
      .pop() || ''
  ).replace(/^[.-]+/, '')
