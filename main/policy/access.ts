import { ability } from '../../shared/abilities'
import { editKey, savedAccess, type Access } from '../../shared/catalog'
import type { Thread } from '../../shared/model'
import type { Store } from '../context'
import { evaluate } from './evaluate'

export const wordsOnly = (provider: string) => ability(provider).tools === 'api'
/**
 * What the agent of a conversation may do. A saved choice always counts. Without one, a new conversation
 * may edit its folder where the rules allow that, and reads otherwise. An AI that only answers with words has
 * nothing to change anything with, so it reads, and rules against writing do not concern it.
 */
export function accessOf(
  s: Store,
  t: Pick<Thread, 'root' | 'provider'> & Partial<Pick<Thread, 'id' | 'model'>>,
  known?: Parameters<typeof evaluate>[9]
): Access {
  if (wordsOnly(t.provider)) return 'read'
  const id = t.id ?? 0
  const saved = s.read(editKey(id, t.provider))
  if (saved !== undefined) return savedAccess(saved, t.provider)
  if (!['claude', 'codex'].includes(t.provider) || id <= s.read('accessSince', 0)) return 'read'
  try {
    const verdict = evaluate(
      s,
      t.root,
      t.provider,
      t.model || '',
      true,
      undefined,
      undefined,
      false,
      false,
      known
    )
    return verdict.allowed && !verdict.approvals.includes('write') ? 'edit' : 'read'
  } catch {
    return 'read'
  }
}
