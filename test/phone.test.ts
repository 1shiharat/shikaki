const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
import type { ChatMessage } from '../shared/model'
import type { PhoneChat, PhoneList, PhoneTalk } from '../shared/phone'

async function load(file: string) {
  const { build } = require('esbuild') as typeof import('esbuild')
  const result = await build({ entryPoints: [file], bundle: true, write: false, format: 'cjs' })
  const module = { exports: {} }
  new Function('module', 'exports', result.outputFiles[0].text)(module, module.exports)
  return module.exports
}
const message = (id: number, body: string): ChatMessage => ({
  ...{ id, sid: 1, role: 'assistant', body, provider: null, created: 0, usage: null }
})
test('what stayed the same keeps being the same object', async () => {
  const { take } = (await load('mobile/take.ts')) as typeof import('../mobile/take')
  const chat = { sid: 1, title: 'One' } as PhoneChat
  const list = { talks: [] } as unknown as PhoneList
  const begin = { line: 'begin' as const, talks: new Map() }
  const first = take(begin, { at: 1, list, chat, messages: [message(1, 'a'), message(2, 'b')] }, 1)
  const next = take(first, { at: 2, messages: [1, message(2, 'bc'), message(3, 'd')] }, 1)
  const [before, after] = [first.talks.get(1)!, next.talks.get(1)!]
  assert.equal(next.line, 'on')
  assert.equal(next.list, list)
  assert.equal(after.chat, chat)
  assert.equal(after.messages[0], before.messages[0])
  assert.deepEqual(
    after.messages.map((m) => m.body),
    ['a', 'bc', 'd']
  )
  assert.equal(take(next, { at: 3 }, 1).talks, next.talks)
  assert.equal(take(next, { at: 3, chat: null }, 1).talks.get(1)?.chat, null)
})
test('what needs the person stands first, and quiet bots are found by searching', async () => {
  const { groupsOf } = (await load('mobile/groups.ts')) as typeof import('../mobile/groups')
  const now = new Date(2026, 5, 10, 12).getTime()
  const talk = (id: number, more: Partial<PhoneTalk> = {}): PhoneTalk =>
    ({
      id,
      project: 1,
      title: 'T' + id,
      last: 'assistant',
      line: '',
      provider: 'claude',
      updated: now,
      ...more
    }) as PhoneTalk
  const list = {
    talks: [
      talk(1),
      talk(2, { last: 'failed' }),
      talk(3),
      talk(4),
      talk(5, { unread: 1 }),
      talk(6, { bot: 9, title: 'Digest' }),
      talk(7, { last: null }),
      talk(8, { updated: now - 86400000 }),
      talk(10, { bot: 9 })
    ],
    bots: [{ id: 9, name: 'Mori', home: 6 }],
    waiting: [3, 10],
    running: [4],
    projects: [{ id: 1, root: '/work/reports', trusted: true }]
  } as unknown as PhoneList
  const shown = (query: string) =>
    groupsOf(list, query, now).map(({ label, talks }) => [label, talks.map((t) => t.id)])
  assert.deepEqual(shown(''), [
    ['needed', [3, 10, 2]],
    ['running', [4]],
    ['unread', [5]],
    ['aiToday', [1]],
    ['yesterday', [8]]
  ])
  assert.deepEqual(shown('digest'), [['aiToday', [6]]])
  assert.deepEqual(shown('mori'), [
    ['needed', [10]],
    ['aiToday', [6]]
  ])
  assert.equal(groupsOf(list, 'reports', now).flatMap((x) => x.talks).length, 8)
})
