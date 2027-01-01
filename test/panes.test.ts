const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
type Shape = import('../renderer/files/panes').Shape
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
const panes = load('renderer/files/panes.ts') as Promise<typeof import('../renderer/files/panes')>
const model = load('renderer/workspace/model.ts') as Promise<typeof import('../renderer/workspace/model')>
const row = (ratio: number, first: Shape, second: Shape): Shape => ({ way: 'row', ratio, first, second })
const column = (ratio: number, first: Shape, second: Shape): Shape => ({
  way: 'column',
  ratio,
  first,
  second
})

test('terminals stand where they were put', async () => {
  const p = await panes
  let now = p.single(0)
  now = p.divide(now, 0, 1, 'right')
  now = p.divide(now, 1, 2, 'down')
  assert.deepEqual(now, { shape: row(0.5, 0, column(0.5, 1, 2)), chosen: 2 })
  assert.deepEqual(
    [...p.places(now.shape).panes].map(([pane, b]) => [pane, b.x, b.y, b.w, b.h]),
    [
      [0, 0, 0, 0.5, 1],
      [1, 0.5, 0, 0.5, 0.5],
      [2, 0.5, 0.5, 0.5, 0.5]
    ]
  )
  assert.deepEqual(
    p.places(now.shape).bars.map((x) => [x.path, x.way]),
    [
      ['', 'row'],
      ['b', 'column']
    ]
  )
  // A bar only moves its own two sides, and never closes one of them.
  const moved = p.resized(now.shape, 'b', 0.02)
  assert.deepEqual(moved, row(0.5, 0, column(0.1, 1, 2)))
  // The next one by its place, not by its number.
  assert.equal(p.beside(now.shape, 0, 'right'), 1)
  assert.equal(p.beside(now.shape, 2, 'up'), 1)
  assert.equal(p.beside(now.shape, 2, 'left'), 0)
  assert.equal(p.beside(now.shape, 0, 'up'), undefined)
  assert.equal(p.sideOf(0.2, 0.5), 'left')
  assert.equal(p.sideOf(0.6, 0.9), 'down')
})

test('one that leaves gives its room and the keyboard to its neighbour', async () => {
  const p = await panes
  const now = { shape: row(0.3, 0, column(0.5, 1, 2)), chosen: 1 }
  assert.deepEqual(p.without(now, 1), { shape: row(0.3, 0, 2), chosen: 2, big: undefined })
  assert.deepEqual(p.without(now, 0), { shape: column(0.5, 1, 2), chosen: 1, big: undefined })
  assert.equal(p.without(now, 9), now)
  assert.equal(p.without(p.single(4), 4), undefined)
  // Moved to the other side, nothing is lost. Dropped on itself, nothing happens.
  assert.deepEqual(p.carry(now, 0, 2, 'down'), { shape: column(0.5, 1, column(0.5, 2, 0)), chosen: 0 })
  assert.equal(p.carry(now, 1, 1, 'left'), now)
})

test('everyone gets the same room, and gives it back', async () => {
  const p = await panes
  const uneven = { shape: row(0.8, 0, row(0.9, 1, column(0.2, 2, 3))), chosen: 0 }
  const level = p.levelled(uneven)
  const widths = [...p.places(level.shape).panes.values()].map((b) => Math.round(b.w * 300))
  assert.deepEqual(widths, [100, 100, 100, 100])
  assert.ok(p.isEven(level.shape) && !p.isEven(uneven.shape))
  assert.deepEqual(p.levelled(level).shape, uneven.shape)
  const plain = { shape: row(0.5, 0, 1), chosen: 0 }
  assert.equal(p.levelled(plain), plain)
})

test('there are never more than eight', async () => {
  const p = await panes
  let now = p.quarter(p.single(0), 0, [1, 2, 3])
  assert.deepEqual(now.shape, row(0.5, column(0.5, 0, 1), column(0.5, 2, 3)))
  assert.equal(now.chosen, 0)
  for (const pane of [4, 5, 6, 7, 8]) now = p.divide(now, now.chosen, pane, 'right')
  assert.equal(p.leaves(now.shape).length, 8)
  assert.equal(p.quarter(now, 0, [20, 21, 22]), now)
  now = p.without(p.without(now, 7)!, 6)!
  assert.equal(p.quarter(now, 0, [20, 21, 22]), now)
  assert.deepEqual(
    [p.stepped(now, 1), p.stepped(p.stepped(now, 1), -1)].map((x) => x.chosen).at(-1),
    now.chosen
  )
})

test('what was written down is only read when it holds together', async () => {
  const p = await panes
  const kept = { shape: row(0.4, 0, column(0.6, 1, 2)), chosen: 2, big: true }
  assert.deepEqual(p.readSplit(JSON.parse(JSON.stringify(kept)), 0, 61), { shape: kept.shape, chosen: 2 })
  assert.equal(p.readSplit({ shape: row(0.5, 0, 0), chosen: 0 }, 0, 61), undefined)
  assert.equal(p.readSplit({ shape: row(0.5, 1, 2), chosen: 1 }, 0, 61), undefined)
  assert.equal(p.readSplit({ shape: row(0.5, 0, 99), chosen: 0 }, 0, 61), undefined)
  assert.equal(p.readSplit({ shape: 0, chosen: 0 }, 0, 61), undefined)
  assert.equal(p.readSplit('x', 0, 61), undefined)
  assert.deepEqual(p.readSplit({ shape: row(9, 0, 1), chosen: 7 }, 0, 61), {
    shape: row(0.5, 0, 1),
    chosen: 0
  })
})

test('a tab with several terminals stays one tab', async () => {
  const [p, w] = [await panes, await model]
  const tab = () => w.tabsOf(a).find((t) => t.id === 'terminal:1:0')!
  let a = w.open(w.empty(), w.terminalTab(1, 0, 'codex'))
  a = w.resplit(a, 'terminal:1:0', (split) => p.divide(split, 0, 1, 'right'))
  a = w.resplit(a, 'terminal:1:0', (split) => p.divide(split, 1, 2, 'down'))
  assert.deepEqual(w.panesOf(tab()), [0, 1, 2])
  assert.equal(w.nextPane(a, 1), 3)
  a = w.open(a, w.toolTab('changes'))
  // Asking for one of them shows the tab it is in, with the keyboard on it.
  a = w.open(a, w.terminalTab(1, 1))
  assert.equal(w.tabsOf(a).length, 2)
  assert.deepEqual([w.current(a)?.id, tab().split?.chosen], ['terminal:1:0', 1])
  // The one the tab began with goes. Shells are left, and its number is not given to a new tab.
  a = w.resplit(a, 'terminal:1:0', (split) => p.without(split, 0))
  assert.deepEqual([tab().pane, tab().agent, w.panesOf(tab())], [1, undefined, [1, 2]])
  assert.equal(w.nextPane(a, 1), 3)
  // After a restart it is the same tab with a new name, and still the one that is shown.
  const again = w.parse(JSON.stringify(a))!
  assert.equal(w.current(again)?.id, 'terminal:1:1')
  assert.deepEqual(w.panesOf(w.current(again)!), [1, 2])
  // One of them gets a tab of its own, and what is left is an ordinary tab.
  a = w.detach(a, 'terminal:1:0', 1)
  assert.deepEqual(
    w
      .tabsOf(a)
      .filter((t) => t.kind === 'terminal')
      .map((t) => [w.panesOf(t), t.split]),
    [
      [[2], undefined],
      [[1], undefined]
    ]
  )
  assert.deepEqual(w.panesOf(w.current(a)!), [1])
  // Also the one the tab is named after. Two tabs never have the same name.
  a = w.resplit(a, 'terminal:1:1', (split) => p.divide(split, 1, 3, 'left'))
  a = w.detach(a, 'terminal:1:1', 1)
  const ids = w.tabsOf(a).map((t) => t.id)
  assert.equal(new Set(ids).size, 4)
  assert.deepEqual(w.panesOf(w.current(a)!), [1])
})

test('a kept arrangement brings back the frames, and takes no terminal apart', async () => {
  const [p, w] = [await panes, await model]
  Object.assign(globalThis, {
    localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
  })
  const layouts = (await load(
    'renderer/workspace/layouts.ts'
  )) as typeof import('../renderer/workspace/layouts')
  let kept = w.open(w.empty(), w.terminalTab(1, 0))
  kept = w.resplit(kept, 'terminal:1:0', (split) => p.quarter(split, 0, [1, 2, 3]))
  const layout = layouts.layoutOf(kept)
  const where = { sid: 2, keep: new Set<string>(), live: [0], talks: new Set([1, 2]) }
  // In another conversation, the shell that is open there is the first of the four.
  const next = layouts.arrange(w.open(w.empty(), w.terminalTab(2, 0)), layout, where)
  assert.deepEqual(
    w.tabsOf(next).map((t) => [t.sid, w.panesOf(t)]),
    [[2, [0, 1, 2, 3]]]
  )
  // More shells than the layout has stay together.
  let many = w.open(w.empty(), w.terminalTab(2, 0))
  many = w.resplit(many, 'terminal:2:0', (split) => p.divide(split, 0, 5, 'down'))
  const small = layouts.layoutOf(w.open(w.empty(), w.terminalTab(1, 0)))
  assert.deepEqual(w.panesOf(w.tabsOf(layouts.arrange(many, small, where))[0]), [0, 5])
})
