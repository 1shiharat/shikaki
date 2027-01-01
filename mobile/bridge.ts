import type { QuickBridge } from '../shared/presence'
import type { PhoneAction, PhoneAsk, PhoneReply, Refusal } from '../shared/phone'

declare global {
  interface Window {
    quick?: QuickBridge
  }
}
/** This phone is not paired, or not any more. */
export class Over extends Error {}
/** The computer heard it and said no. */
export class Declined extends Error {
  constructor(readonly code: Refusal) {
    super(code)
  }
}
/** In the small window of the computer itself there is no network in between, and nothing to pair. */
export const near = window.quick
const code = near ? '' : location.hash.slice(1)
if (code) history.replaceState(history.state, '', '/')
/** The key lives as long as the tab. */
let token: string = (!code && sessionStorage.getItem('device')) || ''
export const paired = () => !!near || !!token || !!code

async function post(path: string, body: object, signal?: AbortSignal) {
  const response = await fetch('/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
    signal
  })
  if (response.status === 401 || response.status === 403) throw new Over()
  if (!response.ok && response.status !== 409) throw Error(String(response.status))
  const value = await response.json()
  if (response.status === 409) throw new Declined(value.error)
  return value
}
let pairing: Promise<void> | undefined
/** Hands over the code from the picture, once. */
export function pair() {
  if (token || !code) return Promise.resolve()
  pairing ??= post('pair', { code }).then(
    (x: { token: string }) => {
      token = x.token
      sessionStorage.setItem('device', token)
    },
    (e: unknown) => {
      pairing = undefined
      throw e
    }
  )
  return pairing
}
export async function ask<K extends PhoneAction>(
  action: K,
  body: PhoneAsk<K>,
  signal?: AbortSignal,
  pictures?: string[]
): Promise<PhoneReply[K]> {
  if (near) {
    const answer = await near.ask(action, body, pictures)
    if ('refused' in answer) throw new Declined(answer.refused)
    return answer.value
  }
  await pair()
  return post(action, body, signal)
}
async function copy(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  const box = document.createElement('textarea')
  box.value = text
  document.body.append(box)
  box.select()
  document.execCommand('copy')
  box.remove()
}
type Asked = Record<string, unknown>
/** The parts of the window that are used here ask for these. Everything else has no way out. */
const calls: Record<string, (p: Asked) => unknown> = {
  copy: (p) => (near ? near.act('copy', { code: String(p.code) }) : copy(String(p.code))),
  link: (p) => {
    const url = String(p.url)
    if (near) return near.act('link', { url })
    if (/^https?:/i.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
  },
  bots: async (p) => ({ picture: await ask('picture', { id: Number((p.command as Asked).id) }) }),
  answer: (p) => ask('answer', p as PhoneAsk<'answer'>),
  stop: (p) => ask('stop', p as PhoneAsk<'stop'>),
  cancel: (p) => ask('cancel', p as PhoneAsk<'cancel'>),
  history: (p) => ask('history', p as PhoneAsk<'history'>)
}
window.shikaki = {
  call: async (action: string, p: Asked) => {
    if (!Object.hasOwn(calls, action)) throw new Declined('invalid')
    return calls[action](p)
  },
  listen: () => () => undefined
} as unknown as typeof window.shikaki
