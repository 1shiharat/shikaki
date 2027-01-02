import { z } from 'zod'

/** A project at Supabase. Its address is always made from this, never taken from an answer or a link. */
export const projectRef = z.string().regex(/^[a-z]{20}$/)
export const projectAddress = (ref: string) => 'https://' + projectRef.parse(ref) + '.supabase.co'
/** The reference within an address like the one above, and nothing for any other address. */
export const refOf = (url: string) => /^https:\/\/([a-z]{20})\.supabase\.co$/.exec(url)?.[1]
const plain = /^sb_publishable_[\w-]{16,200}$/
/** An older key is a signed note that names the role it stands for. Only the public role will do. */
function isAnon(key: string) {
  const body = /^eyJ[\w-]+\.([\w-]+)\.[\w-]+$/.exec(key)?.[1]
  if (!body || key.length > 1000) return false
  try {
    return JSON.parse(atob(body.replaceAll('-', '+').replaceAll('_', '/'))).role === 'anon'
  } catch {
    return false
  }
}
export const publicKey = z.string().refine((key) => plain.test(key) || isAnon(key))

/** Whether an address leads back to the very computer that uses it. Nobody else gets anywhere with it. */
export function onlyHere(value: string) {
  try {
    const name = new URL(value).hostname.replace(/\.$/, '')
    const address = name.replace(/^\[|\]$/g, '')
    return (
      /(?:^|\.)localhost$/.test(name) ||
      /^127\.[\d.]+$/.test(name) ||
      ['0.0.0.0', '::', '::1', '::ffff:0:0'].includes(address) ||
      /^::ffff:7f[\da-f]{2}:/.test(address)
    )
  } catch {
    return false
  }
}
const code = z.string().regex(/^[a-f0-9]{64}$/)
function gatewayUrl(value: string) {
  try {
    const u = new URL(value)
    const near = u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
    return (u.protocol === 'https:' || near) && !u.username && !u.password && !u.search && !u.hash
  } catch {
    return false
  }
}
export const invitation = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('Supabase'), ref: projectRef, key: publicKey, code }),
  z.strictObject({ kind: z.literal('Gateway'), url: z.string().max(1024).refine(gatewayUrl), code })
])
export type Invitation = z.infer<typeof invitation>

export const linkStart = 'shikaki://join/'
const longest = 4096
/** One text that holds everything needed to join, for both kinds of organization. */
export function inviteLink(value: Invitation) {
  const { kind, ...rest } = invitation.parse(value)
  return linkStart + kind.toLowerCase() + '?' + new URLSearchParams(rest)
}
/**
 * Reads a link that was pasted or opened. People also paste the sentence around it, so it ends where
 * something follows that a link never holds, and marks at its end may belong to the sentence.
 */
export function readLink(text: string): Invitation | undefined {
  const found = /shikaki:\/\/join\/(supabase|gateway)\?([\w*.%+=&:/-]+)/.exec(text.slice(0, longest * 2))
  if (!found || found[0].length > longest) return
  const kind = found[1] === 'supabase' ? 'Supabase' : 'Gateway'
  for (const part of [found[2], found[2].replace(/[^a-z\d]+$/i, '')]) {
    const values = new URLSearchParams(part)
    if (new Set(values.keys()).size !== values.size) return
    const link = invitation.safeParse({ ...Object.fromEntries(values), kind })
    if (link.success) return link.data
  }
}
/** Names come from the other side. Nothing in them may turn the text around or hide some of it. */
const named = z.string().transform((text) =>
  Array.from(
    text
      .slice(0, 1000)
      .replace(/[\p{Cc}\p{Zl}\p{Zp}\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, '')
  )
    .slice(0, 128)
    .join('')
    .trim()
)
/** What the holder of an invitation may see before joining. */
export const invited = z.object({
  org: z.string().uuid(),
  name: named.pipe(z.string().min(1)),
  person: named.pipe(z.string().min(1)),
  team: named,
  access: z.enum(['owner', 'admin', 'member', 'viewer']),
  expires: z
    .string()
    .max(64)
    .refine((x) => !Number.isNaN(Date.parse(x)))
})
export type Invited = z.infer<typeof invited>
/** Why a link could not be used, as far as the person can do something about it. */
export const linkProblems = [
  'link',
  'used',
  'late',
  'paused',
  'limit',
  'network',
  'known',
  'changed',
  'server'
] as const
export type LinkProblem = (typeof linkProblems)[number]
export type InvitationReply =
  | { status: 'fill'; url: string; code: string }
  | { status: 'shown'; invited: Invited; host: string }
  | { status: 'joined' }
  | { status: 'failed'; problem: LinkProblem }
export const invitationCommand = z.discriminatedUnion('do', [
  /** Shows what a link leads to. Nothing is joined yet. */
  z.strictObject({ do: z.literal('look'), link: z.string().max(longest * 2) }),
  /** Joins what was shown, and nothing else that the same words might lead to by now. */
  z.strictObject({
    do: z.literal('join'),
    link: z.string().max(longest * 2),
    org: z.string().uuid(),
    host: z.string().max(300)
  })
])
