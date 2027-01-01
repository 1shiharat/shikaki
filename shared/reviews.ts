import { z } from 'zod'

export type Remark = { id: string; author: string; body: string; at: number; url: string }
export type Thread = {
  id: string
  file: string
  line: number | null
  start: number | null
  side: 'LEFT' | 'RIGHT'
  /** The lines moved on since. */
  outdated: boolean
  resolved: boolean
  mayResolve: boolean
  mayReply: boolean
  /** The part of the diff it is about, at most 4000 characters. */
  hunk: string
  remarks: Remark[]
  /** There are more than were read. */
  more: boolean
}
export type Said = Remark & { kind: 'comment' | 'review'; state?: string }
export type ReviewTalk = { head: string; threads: Thread[]; said: Said[]; more: boolean }
export type LineNote = {
  file: string
  line: number
  start?: number
  side: 'LEFT' | 'RIGHT'
  body: string
}

export const threadId = /^[A-Za-z0-9_=+/-]{1,200}$/
export const noteBody = z.string().trim().min(1).max(20000)

export const lineNote: z.ZodType<LineNote> = z
  .object({
    file: z.string().min(1).max(2048),
    line: z.number().int().positive(),
    start: z.number().int().positive().optional(),
    side: z.enum(['LEFT', 'RIGHT']),
    body: noteBody
  })
  .refine((x) => x.start === undefined || x.start < x.line, {
    message: 'Start line must precede end line',
    path: ['start']
  })

const text = (most: number) => z.string().transform((x) => x.slice(0, most))
const web = z.url({ protocol: /^https$/ }).max(2000)
const author = z
  .object({ login: text(100).nullish() })
  .nullish()
  .transform((x) => x?.login || 'ghost')

const page = z
  .object({
    pageInfo: z.object({ hasNextPage: z.boolean().optional() }).nullish(),
    nodes: z.array(z.unknown()).nullish()
  })
  .nullish()

const safePage = z.unknown().transform((x) => page.safeParse(x).data ?? undefined)

const remarkNode = z
  .object({
    id: z.string().min(1).max(200),
    author,
    body: text(60000),
    createdAt: z.string(),
    url: web,
    // The lines a remark is about are the last ones.
    diffHunk: z
      .string()
      .transform((x) => x.slice(-4000))
      .nullish()
  })
  .transform(({ createdAt, diffHunk, ...x }) => ({
    remark: { ...x, at: Date.parse(createdAt) || 0 } satisfies Remark,
    hunk: diffHunk ?? ''
  }))

const threadNode = z
  .object({
    id: z.string().regex(threadId),
    path: text(2048).refine((x) => x.length > 0),
    line: z.number().int().positive().nullish(),
    originalLine: z.number().int().positive().nullish(),
    startLine: z.number().int().positive().nullish(),
    originalStartLine: z.number().int().positive().nullish(),
    diffSide: z.enum(['LEFT', 'RIGHT']).nullish(),
    isOutdated: z.boolean().optional(),
    isResolved: z.boolean().optional(),
    viewerCanResolve: z.boolean().optional(),
    viewerCanUnresolve: z.boolean().optional(),
    viewerCanReply: z.boolean().optional(),
    comments: safePage
  })
  .transform((x): Thread => {
    const rawItems = x.comments?.nodes ?? []
    const items = rawItems
      .slice(0, 50)
      .flatMap((n) => remarkNode.safeParse(n).data ?? [])
      .sort((a, b) => a.remark.at - b.remark.at)
    const hunk = items.find((i) => i.hunk)?.hunk ?? ''
    const remarks = items.map((i) => i.remark)
    const line = x.line ?? x.originalLine ?? null
    const start = x.line != null ? (x.startLine ?? null) : (x.startLine ?? x.originalStartLine ?? null)
    const resolved = !!x.isResolved
    // GitHub reports viewerCanUnresolve separately once a thread is resolved.
    const mayResolve = resolved ? !!(x.viewerCanUnresolve ?? x.viewerCanResolve) : !!x.viewerCanResolve
    return {
      id: x.id,
      file: x.path,
      line,
      start,
      side: x.diffSide ?? 'RIGHT',
      outdated: !!x.isOutdated,
      resolved,
      mayResolve,
      mayReply: !!x.viewerCanReply,
      hunk,
      remarks,
      more: !!(x.comments?.pageInfo?.hasNextPage || rawItems.length > 50)
    }
  })

const commentNode = z
  .object({
    id: z.string().min(1).max(200),
    author,
    body: text(60000),
    createdAt: z.string(),
    url: web
  })
  .transform(({ createdAt, ...x }): Said => ({ ...x, at: Date.parse(createdAt) || 0, kind: 'comment' }))

const reviewNode = z
  .object({
    id: z.string().min(1).max(200),
    author,
    body: text(60000).nullish(),
    submittedAt: z.string().nullish(),
    createdAt: z.string().nullish(),
    url: web,
    state: text(40).nullish()
  })
  .transform(({ body, submittedAt, createdAt, state, ...x }): Said | null => {
    if (!body?.trim()) return null
    return {
      ...x,
      body,
      at: Date.parse(submittedAt || createdAt || '') || 0,
      kind: 'review',
      ...(state ? { state } : {})
    }
  })

const pullNode = z.object({
  headRefOid: z.string().min(1).max(100),
  reviewThreads: safePage,
  comments: safePage,
  reviews: safePage
})

/** Parses an untrusted GraphQL pullRequest node, dropping malformed entries. */
export function parseTalk(raw: unknown): ReviewTalk {
  const pr = pullNode.parse(raw)
  const threads = (pr.reviewThreads?.nodes ?? [])
    .slice(0, 100)
    .flatMap((n) => threadNode.safeParse(n).data ?? [])
    .sort((a, b) => (a.remarks[0]?.at ?? 0) - (b.remarks[0]?.at ?? 0))
  const comments = (pr.comments?.nodes ?? [])
    .slice(0, 100)
    .flatMap((n) => commentNode.safeParse(n).data ?? [])
  const reviews = (pr.reviews?.nodes ?? []).slice(0, 50).flatMap((n) => {
    const parsed = reviewNode.safeParse(n)
    return parsed.success && parsed.data ? [parsed.data] : []
  })
  const said = [...comments, ...reviews].sort((a, b) => a.at - b.at)
  const more = !!(
    pr.reviewThreads?.pageInfo?.hasNextPage ||
    pr.comments?.pageInfo?.hasNextPage ||
    pr.reviews?.pageInfo?.hasNextPage
  )
  return { head: pr.headRefOid, threads, said, more }
}
