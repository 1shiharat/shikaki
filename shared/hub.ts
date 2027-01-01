import { z } from 'zod'

export const hubLists = ['reviews', 'mine', 'open', 'issues'] as const
export type HubList = (typeof hubLists)[number]
const text = (most: number) => z.string().transform((x) => x.slice(0, most))
const check = z.object({
  name: z.string().nullish(),
  conclusion: z.string().nullish(),
  state: z.string().nullish(),
  status: z.string().nullish()
})
/** Whether one check passed, failed or still runs, whichever of the two kinds of GitHub it is. */
export function checkState(x: z.output<typeof check>) {
  const value = (x.conclusion || x.state || x.status || '').toUpperCase()
  if (['SUCCESS', 'NEUTRAL', 'SKIPPED', 'EXPECTED'].includes(value)) return 'passed'
  if (['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(value))
    return 'failed'
  return 'running'
}
const web = z.url({ protocol: /^https$/ }).max(2000)
const person = z
  .object({ login: text(100) })
  .nullish()
  .transform((x) => x?.login ?? '')
const labels = z
  .array(z.object({ name: text(60) }))
  .nullish()
  .transform((x) => (x ?? []).slice(0, 8).map((l) => l.name))
const shared = { number: z.number().int().positive(), title: text(300), url: web, author: person }
/** One line of a list. What GitHub answers is only read, never trusted to be complete. */
export const hubItem = z
  .object({
    ...shared,
    labels,
    updatedAt: z.string(),
    headRefName: text(300).optional(),
    baseRefName: text(300).optional(),
    isDraft: z.boolean().optional(),
    reviewDecision: z.string().nullish(),
    statusCheckRollup: z.array(check).nullish()
  })
  .transform(({ updatedAt, headRefName, baseRefName, isDraft, reviewDecision, statusCheckRollup, ...x }) => {
    const states = (statusCheckRollup ?? []).map(checkState)
    return {
      ...x,
      updated: Date.parse(updatedAt) || 0,
      head: headRefName ?? '',
      base: baseRefName ?? '',
      draft: !!isDraft,
      decision:
        reviewDecision === 'APPROVED' ? 'approved' : reviewDecision === 'CHANGES_REQUESTED' ? 'changes' : '',
      checks: states.includes('failed')
        ? 'failed'
        : states.includes('running')
          ? 'running'
          : states.length
            ? 'passed'
            : ''
    } as const
  })
export type HubItem = z.output<typeof hubItem>
/** What a person reads before work begins with it. */
export const hubDetail = z
  .object({
    ...shared,
    body: text(60000).nullish(),
    state: z.string(),
    headRefOid: z.string().optional(),
    headRefName: text(300).optional(),
    baseRefName: text(300).optional(),
    isCrossRepository: z.boolean().optional(),
    changedFiles: z.number().optional(),
    additions: z.number().optional(),
    deletions: z.number().optional()
  })
  .transform(({ headRefOid, headRefName, baseRefName, isCrossRepository, changedFiles, ...x }) => ({
    ...x,
    body: x.body ?? '',
    sha: headRefOid ?? '',
    head: headRefName ?? '',
    base: baseRefName ?? '',
    fork: !!isCrossRepository,
    files: changedFiles ?? 0
  }))
export type HubDetail = z.output<typeof hubDetail>
/** Why there is no list: no GitHub behind the folder, no program, no account, or anything else. */
export type HubState = 'ok' | 'noRemote' | 'noProgram' | 'signedOut' | 'off' | 'failed'
export type HubAnswer = { state: HubState; items: HubItem[]; detail?: string }

/** The issue or pull request a conversation began with. */
export const origin = z
  .object({
    kind: z.enum(['issue', 'pull']),
    number: z.number().int().positive(),
    title: z.string().max(300),
    url: web,
    author: z.string().max(100).optional()
  })
  .nullish()
export type Origin = NonNullable<z.output<typeof origin>>
export const originKey = (sid: number) => 'hub:' + sid

/** A branch for an issue. Titles in other scripts leave only the number. */
export function issueBranch(number: number, title: string) {
  const words = title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-')
    .slice(0, 6)
    .join('-')
    .slice(0, 48)
    .replace(/-+$/, '')
  return 'issue-' + number + (words && '-' + words)
}
