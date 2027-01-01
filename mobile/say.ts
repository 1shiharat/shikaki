import type { Run } from '../shared/model'
import type { Refusal } from '../shared/phone'
import { tr } from '../renderer/i18n'
import { toast } from '../renderer/shell/toast'
import { Declined } from './bridge'

const words: Record<Refusal, string> = {
  full: 'phoneFull',
  trust: 'phoneTrust',
  gone: 'phoneGone',
  invalid: 'phoneFailed'
}
/** What one wrote stays where it is. Everything else is simply tried again. */
export function sayWhy(e: unknown, wrote = false) {
  toast(tr(e instanceof Declined ? words[e.code] : wrote ? 'phoneUnsent' : 'phoneLost'), { kind: 'error' })
}
/** What the parts of the window use to act. A failure says why and leaves everything as it was. */
export const run: Run = async (action, payload) => {
  try {
    return await window.shikaki.call(action, payload)
  } catch (e) {
    sayWhy(e)
  }
}
