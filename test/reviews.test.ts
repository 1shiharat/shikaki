const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { lineNote } = require('../dist/shared/reviews.js') as typeof import('../shared/reviews')
const { readTalk, answerThread, settleThread, sendNotes, failedLog } =
  require('../dist/main/git/reviews.js') as typeof import('../main/git/reviews')
const { ghDouble } = require('./ghDouble.ts') as {
  ghDouble: (
    dir: string,
    answers?: Record<string, unknown>
  ) => {
    say: (next: Record<string, unknown>) => void
    asked: () => string[][]
    calls: () => { args: string[]; input: string }[]
  }
}

const windows = process.platform === 'win32'
const headA = 'a'.repeat(40)
const headB = 'b'.repeat(40)
const prWeb = 'https://github.com/acme/orbit/pull/7'
const gheWeb = 'https://ghe.example.org/acme/orbit/pull/7'

function setup(t: import('node:test').TestContext, answers: Record<string, unknown> = {}) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reviews-')))
  const root = path.join(home, 'repo')
  const bin = path.join(home, 'bin')
  fs.mkdirSync(root)
  execFileSync('git', ['init', '-qb', 'main'], { cwd: root, stdio: 'ignore' })
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/acme/orbit.git'], {
    cwd: root,
    stdio: 'ignore'
  })
  const gh = ghDouble(bin, answers)
  const before = process.env.PATH
  process.env.PATH = bin + path.delimiter + before
  t.after(() => {
    process.env.PATH = before
    fs.rmSync(home, { recursive: true, force: true })
  })
  return { root, gh }
}

test('lineNote validates paths, line bounds, sides and trimmed bodies', () => {
  assert.deepEqual(
    lineNote.parse({ file: 'src/a.ts', line: 12, start: 10, side: 'RIGHT', body: '  Check null  ' }),
    { file: 'src/a.ts', line: 12, start: 10, side: 'RIGHT', body: 'Check null' }
  )
  assert.deepEqual(lineNote.parse({ file: 'a.ts', line: 1, side: 'LEFT', body: 'Removed' }), {
    file: 'a.ts',
    line: 1,
    side: 'LEFT',
    body: 'Removed'
  })
  const bad = [
    { file: '', line: 1, side: 'RIGHT', body: 'x' },
    { file: 'a'.repeat(2049), line: 1, side: 'RIGHT', body: 'x' },
    { file: 'a.ts', line: 0, side: 'RIGHT', body: 'x' },
    { file: 'a.ts', line: 1.5, side: 'RIGHT', body: 'x' },
    { file: 'a.ts', line: 5, start: 5, side: 'RIGHT', body: 'x' },
    { file: 'a.ts', line: 5, start: 6, side: 'RIGHT', body: 'x' },
    { file: 'a.ts', line: 5, start: 0, side: 'RIGHT', body: 'x' },
    { file: 'a.ts', line: 5, side: 'CENTER', body: 'x' },
    { file: 'a.ts', line: 5, side: 'RIGHT', body: '   \n\t  ' },
    { file: 'a.ts', line: 5, side: 'RIGHT', body: 'x'.repeat(20001) }
  ]
  for (const item of bad) assert.equal(lineNote.safeParse(item).success, false)
})

test(
  'readTalk parses threads, remarks, comments, reviews, ordering and host flags',
  { skip: windows },
  async (t) => {
    const talkData = {
      data: {
        repository: {
          pullRequest: {
            headRefOid: headA,
            reviewThreads: {
              pageInfo: { hasNextPage: false },
              nodes: [
                {
                  id: 'PRRT_later',
                  path: 'src/b.ts',
                  line: null,
                  originalLine: 30,
                  startLine: null,
                  originalStartLine: 25,
                  diffSide: 'LEFT',
                  isOutdated: true,
                  isResolved: true,
                  viewerCanResolve: false,
                  viewerCanReply: true,
                  comments: {
                    pageInfo: { hasNextPage: true },
                    nodes: [
                      {
                        id: 'PRRC_2',
                        author: { login: 'ren' },
                        body: 'Second',
                        createdAt: '2026-12-30T12:00:00Z',
                        url: prWeb + '#discussion_r2',
                        diffHunk: '@@ -25,6 +25,2 @@\n-old'
                      },
                      {
                        id: 'PRRC_1',
                        author: { login: 'noa' },
                        body: 'First',
                        createdAt: '2026-12-30T11:00:00Z',
                        url: prWeb + '#discussion_r1',
                        diffHunk: '@@ -25,6 +25,2 @@\n-old'
                      }
                    ]
                  }
                },
                {
                  id: 'PRRT_first',
                  path: 'src/a.ts',
                  line: 14,
                  originalLine: 14,
                  startLine: 10,
                  originalStartLine: 10,
                  diffSide: 'RIGHT',
                  isOutdated: false,
                  isResolved: false,
                  viewerCanResolve: true,
                  viewerCanReply: true,
                  comments: {
                    pageInfo: { hasNextPage: false },
                    nodes: [
                      {
                        id: 'PRRC_0',
                        author: { login: 'aki' },
                        body: 'Look here',
                        createdAt: '2026-12-30T09:00:00Z',
                        url: prWeb + '#discussion_r0',
                        diffHunk: '@@ -1,2 +10,5 @@\n+new'
                      }
                    ]
                  }
                }
              ]
            },
            comments: {
              pageInfo: { hasNextPage: false },
              nodes: [
                {
                  id: 'IC_1',
                  author: { login: 'mika' },
                  body: 'General note',
                  createdAt: '2026-12-30T10:30:00Z',
                  url: prWeb + '#issuecomment-1'
                }
              ]
            },
            reviews: {
              pageInfo: { hasNextPage: true },
              nodes: [
                {
                  id: 'PRR_empty',
                  author: { login: 'noa' },
                  body: '   ',
                  submittedAt: '2026-12-30T08:00:00Z',
                  url: prWeb + '#pullrequestreview-1',
                  state: 'COMMENTED'
                },
                {
                  id: 'PRR_body',
                  author: { login: 'ren' },
                  body: 'Needs one fix',
                  submittedAt: '2026-12-30T09:30:00Z',
                  url: prWeb + '#pullrequestreview-2',
                  state: 'CHANGES_REQUESTED'
                }
              ]
            }
          }
        }
      }
    }

    const { root, gh } = setup(t, {
      'pr view 7': { url: prWeb },
      'api graphql': talkData
    })
    const talk = await readTalk(root, 7)
    assert.equal(talk.head, headA)
    assert.equal(talk.more, true)
    assert.deepEqual(
      talk.threads.map((x) => x.id),
      ['PRRT_first', 'PRRT_later']
    )
    assert.deepEqual(talk.threads[0], {
      id: 'PRRT_first',
      file: 'src/a.ts',
      line: 14,
      start: 10,
      side: 'RIGHT',
      outdated: false,
      resolved: false,
      mayResolve: true,
      mayReply: true,
      hunk: '@@ -1,2 +10,5 @@\n+new',
      remarks: [
        {
          id: 'PRRC_0',
          author: 'aki',
          body: 'Look here',
          at: Date.parse('2026-12-30T09:00:00Z'),
          url: prWeb + '#discussion_r0'
        }
      ],
      more: false
    })
    assert.deepEqual(
      [talk.threads[1].line, talk.threads[1].start, talk.threads[1].outdated, talk.threads[1].more],
      [30, 25, true, true]
    )
    assert.deepEqual(
      talk.threads[1].remarks.map((r) => r.id),
      ['PRRC_1', 'PRRC_2']
    )
    assert.deepEqual(
      talk.said.map((s) => [s.id, s.kind, s.state]),
      [
        ['PRR_body', 'review', 'CHANGES_REQUESTED'],
        ['IC_1', 'comment', undefined]
      ]
    )

    const gqlCall = gh.asked().at(-1)!
    assert.equal(gqlCall.includes('--hostname'), false)
    assert.ok(gqlCall.includes('owner=acme'))
    assert.ok(gqlCall.includes('name=orbit'))
    assert.ok(gqlCall.includes('number=7'))
    const queryArg = gqlCall.find((a) => a.startsWith('query='))!
    assert.equal(queryArg.includes('acme'), false)
    assert.equal(queryArg.includes('orbit'), false)

    // Non-github.com hosts must pass --hostname.
    gh.say({ 'pr view 7': { url: gheWeb }, 'api graphql': talkData })
    await readTalk(root, 7)
    const gheCall = gh.asked().at(-1)!
    const hostIdx = gheCall.indexOf('--hostname')
    assert.ok(hostIdx > 0)
    assert.equal(gheCall[hostIdx + 1], 'ghe.example.org')
  }
)

test(
  'readTalk survives hostile answers, maps null authors to ghost and caps sizes',
  { skip: windows },
  async (t) => {
    const hugeBody = 'B'.repeat(10 * 1024 * 1024)
    const hugeHunk = 'H'.repeat(9000)
    const { root } = setup(t, {
      'pr view 7': { url: prWeb },
      'api graphql': {
        data: {
          repository: {
            pullRequest: {
              headRefOid: headA,
              reviewThreads: {
                pageInfo: { hasNextPage: false },
                nodes: [
                  null,
                  { id: 'bad id with spaces', path: 'x.ts', comments: { nodes: [] } },
                  { id: 'PRRT_badline', path: 'x.ts', line: 'not-a-number', comments: { nodes: [] } },
                  {
                    id: 'PRRT_ok+1/2=_-',
                    path: 'src/ok.ts',
                    line: 3,
                    diffSide: 'RIGHT',
                    isOutdated: false,
                    isResolved: false,
                    viewerCanResolve: true,
                    viewerCanReply: true,
                    comments: {
                      pageInfo: { hasNextPage: false },
                      nodes: [
                        {
                          id: 'bad-url',
                          author: null,
                          body: 'x',
                          createdAt: '2026-12-30T00:00:00Z',
                          url: 'javascript:alert(1)'
                        },
                        {
                          id: 'bad-type',
                          author: 42,
                          body: 'x',
                          createdAt: '2026-12-30T00:00:00Z',
                          url: prWeb
                        },
                        {
                          id: 'PRRC_ghost',
                          author: null,
                          body: hugeBody,
                          createdAt: '2026-12-30T01:00:00Z',
                          url: prWeb + '#discussion_r9',
                          diffHunk: hugeHunk
                        }
                      ]
                    }
                  }
                ]
              },
              comments: {
                pageInfo: { hasNextPage: false },
                nodes: [
                  { broken: true },
                  {
                    id: 'IC_ghost',
                    author: null,
                    body: 'C'.repeat(100000),
                    createdAt: '2026-12-30T02:00:00Z',
                    url: prWeb + '#issuecomment-2'
                  }
                ]
              },
              reviews: {
                pageInfo: { hasNextPage: false },
                nodes: [
                  { id: 'PRR_bad', author: { login: 'x' }, body: 123, url: prWeb },
                  {
                    id: 'PRR_ghost',
                    author: null,
                    body: 'From deleted user',
                    submittedAt: '2026-12-30T03:00:00Z',
                    url: prWeb + '#pullrequestreview-9',
                    state: 'COMMENTED'
                  }
                ]
              }
            }
          }
        }
      }
    })

    const talk = await readTalk(root, 7)
    assert.equal(talk.threads.length, 1)
    assert.equal(talk.threads[0].hunk.length, 4000)
    assert.equal(talk.threads[0].remarks.length, 1)
    assert.equal(talk.threads[0].remarks[0].author, 'ghost')
    assert.equal(talk.threads[0].remarks[0].body.length, 60000)
    assert.equal(talk.said.length, 2)
    assert.equal(talk.said[0].author, 'ghost')
    assert.equal(talk.said[0].body.length, 60000)
    assert.equal(talk.said[1].author, 'ghost')
    assert.equal(talk.said[1].body, 'From deleted user')
  }
)

test(
  'answerThread and settleThread verify head, validate thread ids and pass values via -f',
  { skip: windows },
  async (t) => {
    const tricky = 'Check $(rm -rf /) and "double" \'single\' `tick`\nsecond line'
    const { root, gh } = setup(t, {
      'pr view 7': { url: gheWeb, headRefOid: headA },
      'api graphql addPullRequestReviewThreadReply': {
        data: { addPullRequestReviewThreadReply: { comment: { id: 'PRRC_new' } } }
      },
      'api graphql resolveReviewThread': {
        data: { resolveReviewThread: { thread: { id: 'PRRT_1', isResolved: true } } }
      },
      'api graphql unresolveReviewThread': {
        data: { unresolveReviewThread: { thread: { id: 'PRRT_1', isResolved: false } } }
      }
    })

    await answerThread(root, 7, headA, 'PRRT_1', tricky)
    const replyArgs = gh.asked().at(-1)!
    assert.ok(replyArgs.includes('--hostname'))
    assert.ok(replyArgs.includes('ghe.example.org'))
    assert.ok(replyArgs.includes('id=PRRT_1'))
    assert.ok(replyArgs.includes('body=' + tricky))
    assert.equal(replyArgs.find((a) => a.startsWith('query='))!.includes(tricky), false)

    await settleThread(root, 7, headA, 'PRRT_1', true)
    assert.match(
      gh
        .asked()
        .at(-1)!
        .find((a) => a.startsWith('query='))!,
      /resolveReviewThread/
    )
    await settleThread(root, 7, headA, 'PRRT_1', false)
    assert.match(
      gh
        .asked()
        .at(-1)!
        .find((a) => a.startsWith('query='))!,
      /unresolveReviewThread/
    )

    // Invalid thread IDs must be rejected before invoking gh.
    const beforeInvalid = gh.asked().length
    for (const badId of ['', 'PRRT bad', 'PRRT"inject', 'a'.repeat(201)]) {
      await assert.rejects(answerThread(root, 7, headA, badId, 'ok'), /Invalid thread/)
      await assert.rejects(settleThread(root, 7, headA, badId, true), /Invalid thread/)
    }
    assert.equal(gh.asked().length, beforeInvalid)

    // Head moved between reading and writing: refuse and send no mutation.
    gh.say({ 'pr view 7': { url: gheWeb, headRefOid: headB } })
    const beforeMoved = gh.asked().length
    await assert.rejects(answerThread(root, 7, headA, 'PRRT_1', 'hello'), /^Error: Pull request changed$/)
    await assert.rejects(settleThread(root, 7, headA, 'PRRT_1', true), /^Error: Pull request changed$/)
    const afterMoved = gh.asked().slice(beforeMoved)
    assert.equal(afterMoved.length, 2)
    assert.equal(
      afterMoved.some((args) => args[0] === 'api'),
      false
    )
  }
)

test(
  'sendNotes sends one review over stdin, preserves special text, checks head and does not retry',
  { skip: windows },
  async (t) => {
    const tricky = 'Run $(echo hi) with "quotes", \'single\', \\slash\nand\nnewlines'
    const reviewUrl = prWeb + '#pullrequestreview-42'
    const { root, gh } = setup(t, {
      'pr view 7': { url: prWeb, headRefOid: headA },
      'api POST repos/acme/orbit/pulls/7/reviews': { html_url: reviewUrl }
    })

    const url = await sendNotes(
      root,
      7,
      headA,
      [
        { file: 'src/a.ts', line: 10, side: 'RIGHT', body: tricky },
        { file: 'src/b.ts', line: 20, start: 15, side: 'LEFT', body: 'Range note' }
      ],
      'Summary with $(cmd)\n"quoted"'
    )
    assert.equal(url, reviewUrl)
    const sent = gh.calls().at(-1)!
    assert.deepEqual(sent.args, [
      'api',
      '--method',
      'POST',
      'repos/acme/orbit/pulls/7/reviews',
      '--input',
      '-'
    ])
    assert.deepEqual(JSON.parse(sent.input), {
      commit_id: headA,
      event: 'COMMENT',
      body: 'Summary with $(cmd)\n"quoted"',
      comments: [
        { path: 'src/a.ts', line: 10, side: 'RIGHT', body: tricky },
        { path: 'src/b.ts', line: 20, side: 'LEFT', start_line: 15, start_side: 'LEFT', body: 'Range note' }
      ]
    })

    // Reject 0 or > 100 notes before calling gh.
    const countBeforeBounds = gh.asked().length
    await assert.rejects(sendNotes(root, 7, headA, [], 'empty'))
    const many = Array.from({ length: 101 }, (_, i) => ({
      file: 'a.ts',
      line: i + 1,
      side: 'RIGHT' as const,
      body: 'n'
    }))
    await assert.rejects(sendNotes(root, 7, headA, many, 'too many'))
    assert.equal(gh.asked().length, countBeforeBounds)

    // Head moved: nothing is posted.
    gh.say({
      'pr view 7': { url: prWeb, headRefOid: headB },
      'api POST repos/acme/orbit/pulls/7/reviews': { html_url: reviewUrl }
    })
    const beforeMoved = gh.asked().length
    await assert.rejects(
      sendNotes(root, 7, headA, [{ file: 'src/a.ts', line: 10, side: 'RIGHT', body: 'note' }], ''),
      /^Error: Pull request changed$/
    )
    assert.equal(
      gh
        .asked()
        .slice(beforeMoved)
        .some((a) => a[0] === 'api'),
      false
    )

    // GitHub refusal surfaces the error and does not retry.
    gh.say({
      'pr view 7': { url: prWeb, headRefOid: headA },
      'api POST repos/acme/orbit/pulls/7/reviews':
        'gh: Unprocessable Entity (HTTP 422): Line must be part of the diff'
    })
    const beforeFail = gh.asked().length
    await assert.rejects(
      sendNotes(root, 7, headA, [{ file: 'src/a.ts', line: 99, side: 'RIGHT', body: 'note' }], ''),
      /HTTP 422.*Line must be part of the diff/
    )
    assert.equal(
      gh
        .asked()
        .slice(beforeFail)
        .filter((a) => a[0] === 'api').length,
      1
    )

    // Non-github.com hosts pass --hostname on sendNotes too.
    gh.say({
      'pr view 7': { url: gheWeb, headRefOid: headA },
      'api POST repos/acme/orbit/pulls/7/reviews': { html_url: gheWeb + '#pullrequestreview-99' }
    })
    const gheReview = await sendNotes(
      root,
      7,
      headA,
      [{ file: 'src/a.ts', line: 5, side: 'RIGHT', body: 'ghe note' }],
      ''
    )
    assert.equal(gheReview, gheWeb + '#pullrequestreview-99')
    const gheSent = gh.calls().at(-1)!
    assert.deepEqual(gheSent.args, [
      'api',
      '--hostname',
      'ghe.example.org',
      '--method',
      'POST',
      'repos/acme/orbit/pulls/7/reviews',
      '--input',
      '-'
    ])
  }
)

test(
  'failedLog checks remote, strips columns and ANSI, and trims to last 12000 chars at line start',
  { skip: windows },
  async (t) => {
    const shortLog = [
      'unit-tests\tRun tests\t\ufeff2026-12-30T10:00:01.1234567Z \u001b[32mPASS\u001b[0m a.test.ts',
      'unit-tests\tRun tests\t2026-12-30T10:00:02.1234567Z \u001b[1;31mFAIL\u001b[0m b.test.ts',
      'unit-tests\tRun tests\t2026-12-30T10:00:02.5000000Z \u001b]8;;https://example.org\u0007details\u001b]8;;\u0007'
    ].join('\r\n')

    const longLines = Array.from(
      { length: 400 },
      (_, i) => `build\tTest\t2026-12-30T10:00:00Z line-${String(i).padStart(4, '0')} ${'x'.repeat(40)}`
    )
    const { root, gh } = setup(t, {
      'run view 101 --job 202': shortLog,
      'run view 101 --job 303': longLines.join('\n') + '\n'
    })

    const short = await failedLog(root, 'https://github.com/acme/orbit/actions/runs/101/job/202')
    assert.deepEqual(short, {
      name: 'unit-tests',
      text: 'PASS a.test.ts\nFAIL b.test.ts\ndetails'
    })
    assert.deepEqual(gh.asked().at(-1), ['run', 'view', '101', '--job', '202', '--log-failed'])

    const trimmed = await failedLog(root, 'https://github.com/acme/orbit/actions/runs/101/job/303')
    assert.equal(trimmed.name, 'build')
    assert.ok(trimmed.text.length <= 12000)
    assert.ok(trimmed.text.startsWith('line-'))
    assert.ok(trimmed.text.endsWith('line-0399 ' + 'x'.repeat(40)))

    // Refuse URLs of other repositories or wrong shapes without calling gh.
    const beforeBad = gh.asked().length
    const refused = [
      'https://github.com/acme/other/actions/runs/101/job/202',
      'https://github.com/evil/orbit/actions/runs/101/job/202',
      'http://github.com/acme/orbit/actions/runs/101/job/202',
      'https://github.com/acme/orbit/actions/runs/101',
      'https://github.com/acme/orbit/pull/7'
    ]
    for (const url of refused) await assert.rejects(failedLog(root, url))
    assert.equal(gh.asked().length, beforeBad)
  }
)
