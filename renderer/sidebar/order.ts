import { z } from 'zod'
import { preferencesStore as storage } from '../shell/preferences'

export const folderOrders = ['recent', 'name', 'hand'] as const
export const talkOrders = ['made', 'recent', 'name'] as const
const saved = z.object({
  folders: z.enum(folderOrders).catch('recent'),
  talks: z.enum(talkOrders).catch('made'),
  /** The same for the list without folders, which is sorted by day unless somebody asks for the names. */
  chats: z.enum(['recent', 'name']).catch('recent'),
  /** What a row tells besides the title. */
  line: z.boolean().catch(true),
  mark: z.boolean().catch(true),
  /** Repositories in the order the person gave them. What is not here comes after, the newest first. */
  hand: z.array(z.string()).max(1000).catch([])
})
export type Order = z.output<typeof saved>
export const usualOrder = saved.parse({})

export function readOrder(): Order {
  try {
    return saved.catch(usualOrder).parse(JSON.parse(storage.getItem('listOrder') || '{}'))
  } catch {
    return usualOrder
  }
}
export function keepOrder(order: Order) {
  storage.setItem('listOrder', JSON.stringify(order))
}
/** Puts one repository before another, or at the end. */
export function moved(shown: string[], repo: string, before: string | null) {
  const rest = shown.filter((x) => x !== repo)
  const at = before === null ? rest.length : rest.indexOf(before)
  if (at < 0 || !shown.includes(repo)) return shown
  return [...rest.slice(0, at), repo, ...rest.slice(at)]
}
