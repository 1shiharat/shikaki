import { z } from 'zod'
import { lineNote, noteBody, parseTalk, threadId, type LineNote, type ReviewTalk } from '../../shared/reviews'
import { run } from './git'
import { remoteOf } from './hub'

const network = { timeout: 60000 }
const web = z.url({ protocol: /^https$/ }).max(2000)
const prUrl = z.object({ url: web })
const prHead = z.object({ url: web, headRefOid: z.string().min(1).max(100) })
const notesInput = z.array(lineNote).min(1).max(100)
const reviewBody = z.string().trim().max(20000)
const reviewCreated = z.object({ html_url: web })
const graphqlErrors = z.object({
  errors: z.array(z.object({ message: z.string().optional() })).optional()
})
const segment = /^[A-Za-z0-9._-]+$/
const hostname = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/
const ansi =
  /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[()][0-9A-Za-z]|[@-Z\\-_])/g
const logLimit = 12000

const talkQuery = `query ReadTalk($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      headRefOid
      reviewThreads(first: 100) {
        pageInfo { hasNextPage }
        nodes {
          id
          path
          line
          originalLine
          startLine
          originalStartLine
          diffSide
          isOutdated
          isResolved
          viewerCanResolve
          viewerCanUnresolve
          viewerCanReply
          comments(first: 50) {
            pageInfo { hasNextPage }
            nodes {
              id
              author { login }
              body
              createdAt
              url
              diffHunk
            }
          }
        }
      }
      comments(first: 100) {
        pageInfo { hasNextPage }
        nodes {
          id
          author { login }
          body
          createdAt
          url
        }
      }
      reviews(first: 50) {
        pageInfo { hasNextPage }
        nodes {
          id
          author { login }
          body
          submittedAt
          createdAt
          url
          state
        }
      }
    }
  }
}`

const replyMutation = `mutation AnswerThread($id: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $id, body: $body }) {
    comment { id }
  }
}`

const resolveMutation = `mutation ResolveThread($id: ID!) {
  resolveReviewThread(input: { threadId: $id }) {
    thread { id isResolved }
  }
}`

const unresolveMutation = `mutation UnresolveThread($id: ID!) {
  unresolveReviewThread(input: { threadId: $id }) {
    thread { id isResolved }
  }
}`

function checkNumber(number: number) {
  if (!Number.isInteger(number) || number <= 0) throw Error('Pull request')
}

function checkThread(thread: string) {
  if (!threadId.test(thread)) throw Error('Invalid thread')
}

function hostArgs(host: string) {
  return host === 'github.com' ? [] : ['--hostname', host]
}

function parsePullUrl(raw: string) {
  const url = new URL(web.parse(raw))
  if (url.username || url.password || url.port) throw Error('Pull request URL')
  const host = url.hostname.toLowerCase()
  const [owner, name, kind] = url.pathname.split('/').filter(Boolean)
  if (
    !hostname.test(host) ||
    !owner ||
    !name ||
    owner === '.' ||
    owner === '..' ||
    name === '.' ||
    name === '..' ||
    !segment.test(owner) ||
    !segment.test(name) ||
    kind !== 'pull'
  )
    throw Error('Pull request URL')
  return { host, owner, name }
}

async function pullTarget(root: string, number: number) {
  checkNumber(number)
  const answer = await run(root, 'gh', ['pr', 'view', String(number), '--json', 'url'], network)
  return parsePullUrl(prUrl.parse(JSON.parse(answer)).url)
}

async function checkedTarget(root: string, number: number, head: string) {
  checkNumber(number)
  const answer = await run(root, 'gh', ['pr', 'view', String(number), '--json', 'url,headRefOid'], network)
  const info = prHead.parse(JSON.parse(answer))
  if (!head || info.headRefOid !== head) throw Error('Pull request changed')
  return parsePullUrl(info.url)
}

function readGraphqlError(parsed: unknown) {
  const check = graphqlErrors.safeParse(parsed)
  const first = check.success ? check.data.errors?.find((e) => e.message)?.message : undefined
  return first ? first.slice(0, 800) : undefined
}

export async function readTalk(root: string, number: number): Promise<ReviewTalk> {
  const { host, owner, name } = await pullTarget(root, number)
  const answer = await run(
    root,
    'gh',
    [
      'api',
      'graphql',
      ...hostArgs(host),
      '-f',
      'query=' + talkQuery,
      '-f',
      'owner=' + owner,
      '-f',
      'name=' + name,
      '-F',
      'number=' + number
    ],
    network
  )
  const parsed = JSON.parse(answer) as unknown
  const pr = z
    .object({ data: z.object({ repository: z.object({ pullRequest: z.unknown() }).nullish() }).nullish() })
    .safeParse(parsed).data?.data?.repository?.pullRequest
  if (!pr) throw Error(readGraphqlError(parsed) ?? 'Pull request not found')
  return parseTalk(pr)
}

export async function answerThread(
  root: string,
  number: number,
  head: string,
  thread: string,
  body: string
): Promise<void> {
  checkThread(thread)
  const text = noteBody.parse(body)
  const { host } = await checkedTarget(root, number, head)
  const answer = await run(
    root,
    'gh',
    [
      'api',
      'graphql',
      ...hostArgs(host),
      '-f',
      'query=' + replyMutation,
      '-f',
      'id=' + thread,
      '-f',
      'body=' + text
    ],
    network
  )
  const parsed = JSON.parse(answer) as unknown
  const err = readGraphqlError(parsed)
  if (err) throw Error(err)
  const ok = z
    .object({
      data: z.object({
        addPullRequestReviewThreadReply: z.object({ comment: z.object({ id: z.string().min(1) }) })
      })
    })
    .safeParse(parsed)
  if (!ok.success) throw Error('Reply failed')
}

export async function settleThread(
  root: string,
  number: number,
  head: string,
  thread: string,
  resolved: boolean
): Promise<void> {
  checkThread(thread)
  const { host } = await checkedTarget(root, number, head)
  const answer = await run(
    root,
    'gh',
    [
      'api',
      'graphql',
      ...hostArgs(host),
      '-f',
      'query=' + (resolved ? resolveMutation : unresolveMutation),
      '-f',
      'id=' + thread
    ],
    network
  )
  const parsed = JSON.parse(answer) as unknown
  const err = readGraphqlError(parsed)
  if (err) throw Error(err)
  const field = resolved ? 'resolveReviewThread' : 'unresolveReviewThread'
  const ok = z
    .object({ data: z.object({ [field]: z.object({ thread: z.object({ id: z.string().min(1) }) }) }) })
    .safeParse(parsed)
  if (!ok.success) throw Error('Thread update failed')
}

/** One review with all notes, so that the author gets one message. */
export async function sendNotes(
  root: string,
  number: number,
  head: string,
  notes: LineNote[],
  body: string
): Promise<string> {
  const valid = notesInput.parse(notes)
  const summary = reviewBody.parse(body)
  const { host, owner, name } = await checkedTarget(root, number, head)
  const payload = {
    commit_id: head,
    event: 'COMMENT',
    body: summary,
    comments: valid.map((n) => ({
      path: n.file,
      line: n.line,
      side: n.side,
      ...(n.start !== undefined ? { start_line: n.start, start_side: n.side } : {}),
      body: n.body
    }))
  }
  const answer = await run(
    root,
    'gh',
    [
      'api',
      ...hostArgs(host),
      '--method',
      'POST',
      `repos/${owner}/${name}/pulls/${number}/reviews`,
      '--input',
      '-'
    ],
    { ...network, input: JSON.stringify(payload) }
  )
  const parsed = JSON.parse(answer) as unknown
  const created = reviewCreated.safeParse(parsed)
  if (!created.success) {
    const message = z.object({ message: z.string() }).safeParse(parsed).data?.message
    throw Error(message ? message.slice(0, 800) : 'Review failed')
  }
  return created.data.html_url
}

function parseJobUrl(raw: string) {
  const url = new URL(web.parse(raw))
  if (url.username || url.password || url.port || url.search || url.hash) throw Error('Job URL')
  const host = url.hostname.toLowerCase()
  const match = url.pathname.match(
    /^\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/actions\/runs\/(\d+)\/job\/(\d+)$/
  )
  if (!match || !hostname.test(host)) throw Error('Job URL')
  const [, owner, name, runId, jobId] = match
  if (owner === '.' || owner === '..' || name === '.' || name === '..') throw Error('Job URL')
  return { host, owner, name, runId, jobId, href: url.href }
}

function tailAtLine(text: string, limit: number) {
  if (text.length <= limit) return text
  const start = text.length - limit
  const tail = text.slice(start)
  if (text[start - 1] === '\n') return tail
  const next = tail.indexOf('\n')
  return next >= 0 ? tail.slice(next + 1) : tail
}

/** The end of what a failed check wrote. */
export async function failedLog(root: string, url: string): Promise<{ name: string; text: string }> {
  const { host, owner, name: repo, runId, jobId, href } = parseJobUrl(url)
  await remoteOf(root, href)
  const args = [
    'run',
    'view',
    runId,
    '--job',
    jobId,
    '--log-failed',
    ...(host === 'github.com' ? [] : ['-R', `${host}/${owner}/${repo}`])
  ]
  const raw = await run(root, 'gh', args, network)
  const stripped = raw.replace(ansi, '').replace(/\r\n?/g, '\n').replace(/\n$/, '')
  if (!stripped) return { name: '', text: '' }
  let job = ''
  const lines = stripped.split('\n').map((line) => {
    const match = line.match(/^([^\t]*)\t([^\t]*)\t(.*)$/)
    if (!match) return line
    if (!job && match[1].trim()) job = match[1].trim().slice(0, 200)
    // GitHub Actions often prepends a UTF-8 BOM before the first timestamp of a step.
    return match[3].replace(
      /^\ufeff?\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}) ?/,
      ''
    )
  })
  return { name: job, text: tailAtLine(lines.join('\n'), logLimit) }
}
