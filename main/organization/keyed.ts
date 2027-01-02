import { z } from 'zod'
import { publicKey, refOf } from '../../shared/organization/invitation'

const reasons = ['invalid', 'late', 'absent', 'key', 'paused', 'limit', 'network', 'server'] as const
export type Reason = (typeof reasons)[number]
/** Says why the database refused, in the words the rest of the app already looks for. */
export class Refusal extends Error {
  constructor(
    readonly reason: Reason,
    status?: number
  ) {
    super(status ? 'HTTP ' + status : 'Connection')
  }
}
const raised = z.object({ message: z.string() })
async function reasonOf(response: Response): Promise<Reason> {
  const { status } = response
  if (status === 540) return 'paused'
  if (status === 429) return 'limit'
  if (status === 401 || status === 403) return 'key'
  if (status === 404) return 'absent'
  if (status !== 400) return 'server'
  const message = raised.safeParse(await response.json().catch(() => undefined)).data?.message
  return message === 'Expired invitation'
    ? 'late'
    : message === 'Invalid invitation' || message === 'Invalid device'
      ? 'invalid'
      : 'server'
}
/**
 * Calls the one function of a project at Supabase without an account there. The key in the header is
 * public and only leads to the function, which looks for the key of a device or an invitation in `p`.
 */
export async function keyedCall(
  { url, key }: { url: string; key: string },
  action: string,
  p: object,
  signal = new AbortController().signal
): Promise<unknown> {
  if (!refOf(url) || !publicKey.safeParse(key).success) throw Error('Supabase')
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: key }
  // The older keys are signed notes and are also expected here. The newer ones must not be.
  if (!key.startsWith('sb_')) headers.Authorization = 'Bearer ' + key
  let response
  try {
    response = await fetch(url + '/rest/v1/rpc/shikaki_rpc', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, p }),
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
    })
    if (response.ok) return await response.json()
  } catch {
    signal.throwIfAborted()
    throw new Refusal('network')
  }
  throw new Refusal(await reasonOf(response), response.status)
}
