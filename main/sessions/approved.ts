import { z } from 'zod'

/** Tools and commands a person allowed for the rest of one conversation, in the words of the agent. */
export const approvedRules = z.array(z.string().min(1).max(4000)).max(200).default([])
/** Requests that have not begun. After a stop they are held until the person lets them go on. */
export const unsent = "state in ('queued','editing','held','heldEditing')"
/** How full the memory of a conversation was after its latest answer. */
export const roomKey = (sid: number) => 'room:' + sid
export const savedRoom = z
  .object({ used: z.number(), max: z.number(), talk: z.number().optional() })
  .nullish()
export const ruleKey = (sid: number) => 'approved:' + sid
/** What an agent offers may depend on the folder, because projects bring their own skills. */
export const commandKey = (root: string, provider: string) => 'commands:' + provider + ':' + root
export const traitKey = (root: string, provider: string) => 'traits:' + provider + ':' + root
export const agentTraits = z
  .array(
    z.object({
      id: z.string(),
      name: z.string().optional(),
      options: z.array(
        z.object({ value: z.string(), name: z.string().optional(), help: z.string().optional() })
      ),
      standard: z.string().optional()
    })
  )
  .default([])
export const chosenKey = (sid: number, provider: string) => 'chosen:' + sid + ':' + provider
/** Which agent of Claude Code a conversation began with. It keeps that one for as long as it lasts. */
export const beganKey = (sid: number) => 'began:' + sid
export const beganAs = z.object({ remote: z.string(), agent: z.string() }).nullish()
export const chosenTraits = z.record(z.string(), z.string()).default({})
export const agentCommands = z
  .array(z.object({ name: z.string(), description: z.string(), hint: z.string().optional() }))
  .default([])
