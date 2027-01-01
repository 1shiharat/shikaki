const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
type Area = import('../renderer/workspace/model').Area
type Tab = import('../renderer/workspace/model').Tab
const load = async (file: string) => {
  const { outputFiles } = await (require('esbuild') as typeof import('esbuild')).build({
    entryPoints: [file],
    format: 'cjs',
    bundle: true,
    write: false
  })
  const m = { exports: {} }
  new Function('module', 'exports', outputFiles[0].text)(m, m.exports)
  return m.exports
}
test('mix, split, reorder, pin, close and restore tabs', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  let a = w.open(w.empty(), w.toolTab('changes'))
  a = w.open(a, w.terminalTab(1, 0))
  a = w.open(a, w.fileTab('a.ts'))
  const ids = () => a.groups.map((g) => g.tabs.map((t) => t.id))
  assert.deepEqual(ids(), [['changes', 'terminal:1:0', 'file:a.ts']])
  a = w.move(a, 'terminal:1:0', 1)
  assert.deepEqual(ids(), [['changes', 'file:a.ts'], ['terminal:1:0']])
  assert.equal(a.focus, 1)
  // Opening something already open only reveals it, in whichever group it is.
  a = w.open(a, w.toolTab('changes'))
  assert.deepEqual([a.focus, a.groups[0].active], [0, 'changes'])
  assert.equal(w.current(a)?.kind, 'changes')
  a = w.pin(a, 'file:a.ts')
  assert.deepEqual(ids()[0], ['file:a.ts', 'changes'])
  const again = w.parse(JSON.stringify(a))!
  assert.deepEqual(JSON.parse(JSON.stringify(again)), JSON.parse(JSON.stringify(a)))
  a = w.close(a, ['terminal:1:0'])
  assert.equal(a.groups.length, 1)
  assert.equal(a.closed.length, 0)
  a = w.close(a, ['changes'])
  assert.equal(a.groups[0].active, 'file:a.ts')
  a = w.reopen(a)
  assert.equal(w.current(a)?.id, 'changes')
  a = w.close(a, ['changes', 'file:a.ts'])
  assert.equal(a.open, false)
  assert.equal(w.move(w.open(w.empty(), w.toolTab('work')), 'work', 1).groups.length, 1)
  assert.equal(w.nextPane(w.open(w.empty(), w.terminalTab(1, 0)), 1, [1]), 2)
})
test('tabs move one place at a time without a pointer and pinned tabs stay in front', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  let a = ['a', 'b', 'c'].reduce((area, name) => w.open(area, w.fileTab(name)), w.empty())
  const names = () => a.groups[0].tabs.map((t) => t.file).join('')
  a = w.nudge(a, 'file:c', -1)
  assert.equal(names(), 'acb')
  assert.equal(a.groups[0].active, 'file:c')
  assert.equal(w.nudge(a, 'file:a', -1), a)
  assert.equal(w.nudge(a, 'file:b', 1), a)
  assert.equal(w.nudge(a, 'missing', 1), a)
  a = w.pin(a, 'file:b')
  assert.equal(names(), 'bac')
  assert.equal(w.nudge(a, 'file:a', -1), a)
})
test('choose the neighbour on close and keep the number of tabs bounded', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  let a = w.empty()
  for (let i = 0; i < 60; i++) a = w.open(a, w.fileTab('f' + i))
  assert.equal(w.tabsOf(a).length, w.limit)
  a = w.select(a, 'file:f40')
  a = w.close(a, ['file:f40'])
  assert.equal(w.current(a)?.id, 'file:f41')
  a = w.select(a, 'file:f59')
  a = w.close(a, ['file:f59'])
  assert.equal(w.current(a)?.id, 'file:f58')
  assert.equal(w.current(w.step(a, 1))?.id, a.groups[0].tabs[0].id)
})
test('stored tabs from earlier versions open, damaged ones do not', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  const old = w.adopt(JSON.stringify(['a', { file: 'b', title: 'B', pinned: true }, { file: 4 }]), 'files')
  assert.deepEqual(
    old.groups[0].tabs.map((t) => t.id),
    ['file:b', 'file:a']
  )
  assert.ok(old.open && old.tree)
  assert.equal(w.adopt('{', null).groups[0].tabs.length, 0)
  for (const raw of [null, '', '{', '4', '{}', '{"groups":{}}']) assert.equal(w.parse(raw), undefined)
  const odd = w.parse(
    JSON.stringify({
      open: true,
      ratio: 99,
      focus: 1,
      groups: [
        { active: 'x', tabs: [{ kind: 'shell' }, { kind: 'terminal', sid: 1, pane: 99 }, { kind: 'work' }] },
        { tabs: [{ kind: 'work' }, { kind: 'terminal', sid: 1, pane: 3, agent: 'codex' }] }
      ]
    })
  )!
  assert.deepEqual(
    odd.groups.map((g) => g.tabs.map((t) => t.id)),
    [['work'], ['terminal:1:3']]
  )
  assert.equal(odd.groups[1].tabs[0].agent, undefined)
  assert.equal(odd.ratio, 0.5)
})
test('order repositories, worktrees and conversations', async () => {
  const r = (await load('renderer/sidebar/rows.ts')) as typeof import('../renderer/sidebar/rows')
  const now = new Date(2026, 5, 10, 12).getTime(),
    thread = (id: number, project: number, more = {}) => ({
      id,
      project,
      title: 'T' + id,
      pinned: 0,
      archived: 0,
      unread: 0,
      provider: 'codex',
      model: '',
      updated: now - id * 1000,
      created: id,
      last: 'assistant',
      line: 'line ' + id,
      ...more
    })
  const checkout = (project: number, repo: string, branch: string, main = false) => ({
    project,
    root: '/x/' + branch,
    state: 'ready' as const,
    repo,
    name: 'demo',
    main,
    branch,
    changes: 0,
    conflicts: 0,
    ahead: 0,
    behind: 0,
    upstream: ''
  })
  const source = {
    projects: [1, 2, 3, 4].map((id) => ({ id, root: '/x/p' + id })),
    threads: [
      thread(1, 2),
      thread(2, 2, { pinned: 1 }),
      thread(3, 1, { last: 'failed' }),
      thread(4, 3, { unread: 1, updated: now - 86400000 }),
      thread(5, 1, { archived: 1 }),
      thread(6, 1, { updated: now - 40 * 86400000 })
    ],
    running: [1],
    waiting: [2],
    alias: (id: number) => (id === 3 ? 'Notes' : null),
    checkouts: {
      list: [
        checkout(2, '/x/.git', 'side'),
        checkout(1, '/x/.git', 'main', true),
        { ...checkout(4, '/x/gone', ''), state: 'missing' as const }
      ],
      unopened: [{ repo: '/x/.git', path: '/x/extra', branch: 'extra' }]
    }
  }
  const options = { query: '', folded: new Set<string>(), archived: false }
  assert.deepEqual(
    r.treeRows(source, options).map((x) => x.key),
    [
      'repo:/x/.git',
      'checkout:1',
      'thread:3',
      'thread:6',
      'checkout:2',
      'thread:2',
      'thread:1',
      'unopened:/x/extra',
      'checkout:3',
      'thread:4'
    ]
  )
  // A plain folder stands alone instead of repeating its name on two rows.
  const alone = r.treeRows(source, options).find((x) => x.key === 'checkout:3')!
  assert.equal(alone.type === 'checkout' && alone.top && alone.name, 'Notes')
  const side = r.treeRows(source, options).find((x) => x.key === 'checkout:2')!
  assert.equal(side.type === 'checkout' && side.state, 'waiting')
  assert.deepEqual(
    r.treeRows(source, { ...options, query: 'line 1' }).map((x) => x.key),
    ['repo:/x/.git', 'checkout:2', 'thread:1']
  )
  assert.deepEqual(
    r.activityRows(source, options, now).map((x) => x.key),
    ['section:needed', 'thread:2', 'thread:3', 'section:running', 'thread:1', 'section:unread', 'thread:4']
  )
  assert.deepEqual(
    r.recentRows(source, { ...options, folded: new Set(['section:aiToday']) }, now).map((x) => x.key),
    [
      'section:pinned',
      'thread:2',
      'section:aiToday',
      'section:yesterday',
      'thread:4',
      'section:earlier',
      'thread:6'
    ]
  )
})
test('one tab per request follows the file asked for and survives a restart', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  let a = w.open(w.empty(), w.turnTab(7, 'a.ts'))
  a = w.open(a, w.toolTab('changes'))
  a = w.open(a, w.turnTab(7, 'b.ts'))
  a = w.open(a, w.turnTab(8))
  assert.deepEqual(
    w.tabsOf(a).map((t) => [t.id, t.file]),
    [
      ['turn:7', 'b.ts'],
      ['turn:8', undefined],
      ['changes', undefined]
    ]
  )
  const again = w.parse(JSON.stringify(a))!
  assert.deepEqual(JSON.parse(JSON.stringify(again)), JSON.parse(JSON.stringify(a)))
  assert.equal(
    w.parse(JSON.stringify(a).replaceAll('"message":7', '"message":"x"'))?.groups[0].tabs.length,
    2
  )
})
test('the sizes a page is compared in survive a restart, and broken ones fall back', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  const stage = { apart: true, linked: false, frames: [{ width: 390, height: 844 }] }
  const a = w.patch(w.open(w.empty(), w.toolTab('browser')), 'browser', { stage })
  assert.deepEqual(w.parse(JSON.stringify(a))?.groups[0].tabs[0].stage, stage)
  const broken = JSON.stringify(a).replace('"width":390', '"width":-1')
  assert.equal(w.parse(broken)?.groups[0].tabs[0].stage, undefined)
})
test('a secret tab is never written down', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  let a = w.openWeb(w.empty())
  a = w.patch(a, 'browser', { url: 'http://plain.example/' })
  a = w.openWeb(a, undefined, true)
  const secret = w.current(a)!
  assert.ok(secret.secret && secret.page)
  a = w.patch(a, secret.id, { url: 'http://hidden.example/', name: 'Hidden' })
  // A new page never lands in an empty one of the other kind.
  a = w.openWeb(a)
  assert.ok(!w.current(a)!.secret)
  a = w.openBeside(a, w.webTab(9, 'http://plain.example/2'), secret.id, true)
  const kept = JSON.stringify(w.lasting(a))
  assert.doesNotMatch(kept, /hidden/i)
  assert.ok(!kept.includes(secret.id))
  assert.equal(w.webTabs(w.parse(kept)!).length, 3)
  a = w.close(a, [secret.id])
  assert.ok(!a.closed.some((t) => t.secret))
  assert.equal(w.parse(JSON.stringify({ groups: [{ tabs: [secret] }] }))!.groups[0].tabs.length, 0)
  let only = w.openWeb(w.empty(), undefined, true)
  only = w.lasting(only)
  assert.deepEqual([only.open, w.tabsOf(only).length], [false, 0])
})
test('tabs are held together, put away and moved as one', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  const of = (...names: string[]) => names.reduce((a, x) => w.open(a, w.fileTab(x)), w.empty())
  const order = (a: Area) => a.groups.map((g) => g.tabs.map((t) => t.file).join(''))
  const held = (a: Area, id = 'c') =>
    w
      .membersOf(a, id)
      .map((t) => t.file)
      .join('')
  const c = { id: 'c', name: 'One', hue: 'blue' as const }
  let a = w.bundle(of('a', 'b', 'd', 'e', 'f'), ['file:b', 'file:e'], c)
  assert.deepEqual([order(a), held(a)], [['abedf'], 'be'])
  // Between two of them, or out of one of them, a tab becomes one more. At the edge it does not.
  assert.equal(held(w.move(a, 'file:f', 0, 'file:e')), 'bfe')
  assert.equal(held(w.move(a, 'file:f', 0, 'file:d')), 'be')
  assert.equal(held(w.open(w.select(a, 'file:b'), w.fileTab('x'))), 'bxe')
  assert.equal(held(w.open(w.select(a, 'file:e'), w.fileTab('x'))), 'be')
  assert.equal(held(w.open(w.select(a, 'file:e'), { ...w.fileTab('x'), from: 'file:e' })), 'bex')
  assert.equal(held(w.move(a, 'file:b', 0)), 'e')
  assert.deepEqual([order(w.join(a, 'file:a', 'c')), held(w.join(a, 'file:a', 'c'))], [['beadf'], 'bea'])
  assert.deepEqual(order(w.leave(a, 'file:b')), ['aebdf'])
  // Keys take a tab in and out, and past one that is put away.
  assert.equal(held(w.nudge(a, 'file:a', 1)), 'abe')
  assert.equal(held(w.nudge(a, 'file:e', 1)), 'b')
  a = w.reshape(w.select(a, 'file:b'), 'c', { folded: true })
  assert.equal(w.current(a)?.file, 'd')
  assert.deepEqual(
    w.inSight(a, a.groups[0]).map((t) => t.file),
    ['a', 'd', 'f']
  )
  assert.equal(w.current(w.step(a, -1))?.file, 'a')
  assert.deepEqual(order(w.nudge(a, 'file:a', 1)), ['beadf'])
  // The open one of them stays in sight.
  assert.equal(w.inSight(w.select(a, 'file:e'), w.select(a, 'file:e').groups[0]).length, 4)
  // As one it goes before another tab, and to the other pane.
  assert.deepEqual(order(w.moveCluster(a, 'c', 0)), ['adfbe'])
  assert.equal(w.moveCluster(a, 'c', 0, 'file:e'), a)
  const split = w.moveCluster(a, 'c', 1)
  assert.deepEqual([order(split), split.focus], [['adf', 'be'], 1])
  // A pinned tab and one alone in the other pane belong to nothing.
  assert.equal(held(w.pin(a, 'file:b')), 'e')
  assert.equal(held(w.move(a, 'file:b', 1)), 'e')
  // With the last of them the cluster is gone, and what is written down brings all of it back.
  assert.equal(w.close(a, ['file:b', 'file:e']).clusters.length, 0)
  assert.deepEqual(w.parse(JSON.stringify(a))!.clusters, [{ ...c, folded: true }])
  assert.equal(held(w.unbundle(a, 'c')), '')
  const broken = { ...a, clusters: [{ id: 5 }, { id: 'c', name: 7, hue: 'none' }, { id: 'c' }] }
  assert.deepEqual(w.parse(JSON.stringify(broken))!.clusters, [{ id: 'c', name: '', hue: 'gray' }])
  assert.equal(held(w.parse(JSON.stringify({ ...a, clusters: undefined }))!), '')
})
test('an arrangement comes back without closing what would be lost', async () => {
  const store = new Map<string, string>()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key)
    }
  })
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  const l = (await load('renderer/workspace/layouts.ts')) as typeof import('../renderer/workspace/layouts')
  let a = w.open(w.empty(), w.fileTab('a'))
  a = w.open(a, { ...w.terminalTab(1, 0), title: 'Server' })
  a = w.open(a, w.webTab(0, 'https://example.com/'))
  a = w.open(a, w.secretTab('https://example.com/secret'))
  a = w.open(a, w.turnTab(3))
  a = w.open(a, w.chatTab(2))
  a = w.open(a, w.fileTab(w.docPrefix + '7'))
  const kept = l.layoutOf(w.bundle(a, ['file:a', 'browser'], { id: 'c', name: '', hue: 'red' }))
  const ids = (x: Area) => w.tabsOf(x).map((t) => t.id)
  assert.ok(!ids(kept).some((x) => /turn/.test(x)) && !JSON.stringify(kept).includes('secret"'))
  assert.equal(kept.clusters.length, 1)
  // In a conversation with nothing in it: its own shell, a page of its own, and no tab of itself.
  const fresh = l.arrange(w.empty(), kept, { sid: 2, keep: new Set(), live: [0], talks: new Set([1, 2]) })
  assert.equal(w.tabsOf(fresh).find((t) => t.kind === 'terminal')?.id, 'terminal:2:1')
  assert.equal(w.tabsOf(fresh).find((t) => t.kind === 'terminal')?.title, 'Server')
  assert.ok(!ids(fresh).includes('chat:2'))
  assert.equal(w.membersOf(fresh, 'c').length, 2)
  // Shells that are open are used again. What must stay is behind the rest, and the others can be reopened.
  let busy = w.open(w.empty(), w.terminalTab(1, 3))
  busy = w.open(busy, w.fileTab('unsaved'))
  busy = w.open(busy, w.fileTab('plain'))
  busy = w.open(busy, w.secretTab('https://example.com/', 9))
  const next = l.arrange(busy, kept, {
    sid: 1,
    keep: new Set(['file:unsaved', 'browser:9']),
    live: [3],
    talks: new Set([1, 2])
  })
  assert.ok(['terminal:1:3', 'file:unsaved', 'browser:9', 'chat:2'].every((x) => ids(next).includes(x)))
  assert.deepEqual(
    next.closed.map((t) => t.id),
    ['file:plain']
  )
  // A terminal that starts the program is not a shell. It is neither kept nor used in the place of one.
  const start = w.open(w.empty(), w.terminalTab(1, 62))
  assert.deepEqual(ids(l.layoutOf(start)), [])
  const beside = l.arrange(start, kept, {
    sid: 1,
    keep: new Set(['terminal:1:62']),
    live: [62],
    talks: new Set()
  })
  assert.ok(['terminal:1:0', 'terminal:1:62'].every((x) => ids(beside).includes(x)))
  assert.equal(w.tabsOf(beside).find((t) => t.id === 'terminal:1:62')?.title, undefined)
  // A full arrangement never pushes out what has to stay.
  const full = { ...w.empty(), groups: [{ tabs: [] as Tab[], active: '' }] }
  for (let i = 0; i < w.limit; i++) full.groups[0].tabs.push(w.fileTab('f' + i))
  const crowded = l.arrange(busy, full, {
    sid: 1,
    keep: new Set(['file:unsaved']),
    live: [],
    talks: new Set()
  })
  assert.ok(ids(crowded).includes('file:unsaved') && ids(crowded).length === w.limit)
})
test('panes stand beside or above each other, and one alone has no direction', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  let a = ['a', 'b', 'c'].reduce((area, name) => w.open(area, w.fileTab(name)), w.empty())
  assert.equal(a.way, undefined)
  a = w.split(a, 'file:c', 'column')
  assert.equal(a.way, 'column')
  assert.deepEqual(
    a.groups.map((g) => g.tabs.map((t) => t.file)),
    [['a', 'b'], ['c']]
  )
  // It comes back as it was, and an unknown direction means beside each other.
  const stored = JSON.stringify(a)
  assert.equal(w.parse(stored)?.way, 'column')
  assert.equal(w.parse(stored.replace('"column"', '"diagonal"'))?.way, undefined)
  // Closing the last tab of one pane leaves one, and the next division starts beside it again.
  const one = w.close(a, ['file:c'])
  assert.equal(one.groups.length, 1)
  assert.equal(one.way, undefined)
  assert.equal(w.split(one, 'file:b', undefined).way, undefined)
  // A pane needs something to show: the only tab does not leave its own.
  const only = w.open(w.empty(), w.fileTab('a'))
  assert.equal(w.split(only, 'file:a', 'column').groups.length, 1)
})
test('the tabs of one kind follow each other, in both halves', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  let a = w.open(w.empty(), w.terminalTab(1, 0))
  a = w.open(a, w.fileTab('a'))
  a = w.open(a, w.fileTab('b'))
  a = w.open(a, w.terminalTab(1, 1))
  a = w.split(a, 'terminal:1:1', undefined)
  const front = () => w.current(a)?.id
  assert.equal(front(), 'terminal:1:1')
  a = w.stepKind(a, 1)
  assert.equal(front(), 'terminal:1:0')
  a = w.stepKind(a, -1)
  assert.equal(front(), 'terminal:1:1')
  a = w.select(a, 'file:a')
  a = w.stepKind(a, 1)
  assert.equal(front(), 'file:b')
  a = w.stepKind(a, 1)
  assert.equal(front(), 'file:a')
  // From something else, the first or the last terminal.
  a = w.stepKind(a, 1, 'terminal')
  assert.equal(front(), 'terminal:1:0')
  assert.equal(w.stepKind(a, 1, 'pull'), a)
})
test('the way back through tabs passes those that are closed', async () => {
  const w = (await load('renderer/workspace/model.ts')) as typeof import('../renderer/workspace/model')
  const t = (await load('renderer/workspace/trail.ts')) as typeof import('../renderer/workspace/trail')
  let a = ['a', 'b', 'c', 'd'].reduce((area, name) => w.open(area, w.fileTab(name)), w.empty())
  for (const name of ['a', 'b', 'c', 'd']) t.visit(1, 'file:' + name)
  assert.equal(t.along(2, a, -1), undefined)
  assert.equal(t.along(1, a, 1), undefined)
  a = w.close(a, ['file:c'])
  assert.equal(t.along(1, a, -1), 'file:b')
  t.visit(1, 'file:b')
  assert.equal(t.along(1, a, -1), 'file:a')
  assert.equal(t.along(1, a, -1), undefined)
  assert.equal(t.along(1, a, 1), 'file:b')
  // A new step forgets what lay ahead. The last used tab leads there and back.
  t.visit(1, 'file:a')
  assert.equal(t.along(1, a, 1), undefined)
  assert.equal(t.before(1, a), 'file:b')
  t.visit(1, 'file:b')
  assert.equal(t.before(1, a), 'file:a')
  t.forgetTrail(1)
  assert.equal(t.before(1, a), undefined)
})
