const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { changedIds, emptyCanvas, mergeCanvas, readCanvas, writeCanvas } =
  require('../dist/core/canvas/file.js') as typeof import('../core/canvas/file')
const { arrange } = require('../dist/core/canvas/arrange.js') as typeof import('../core/canvas/arrange')
const edit = require('../dist/core/canvas/edit.js') as typeof import('../core/canvas/edit')
const lines = require('../dist/core/canvas/lines.js') as typeof import('../core/canvas/lines')
const { canvasRequest } = require('../dist/core/canvas/request.js') as typeof import('../core/canvas/request')
type Canvas = import('../core/canvas/file').Canvas

const card = (id: string, x = 0, y = 0, more: object = {}) => ({
  id,
  type: 'text',
  text: id,
  x,
  y,
  width: 100,
  height: 60,
  ...more
})
const read = (value: unknown) => {
  const canvas = readCanvas(JSON.stringify(value))
  assert(canvas)
  return canvas
}
const at = (canvas: Canvas, id: string) => canvas.nodes.find((x) => x.id === id)!
const ids = (...x: string[]) => new Set(x)

test('a canvas keeps what is not known here', () => {
  const file = {
    nodes: [
      { ...card('a'), styleAttributes: { border: 'dotted' } },
      { id: 'w', type: 'weather', x: 1.5, y: 2, width: 9, height: 9, city: 'x' }
    ],
    edges: [{ id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'w', own: [1] }],
    metadata: { version: '1.0' }
  }
  const body = writeCanvas(read(file))
  assert.deepEqual(JSON.parse(body), file)
  assert.equal(writeCanvas(readCanvas(body)!), body)
  // One line for each item, whatever it holds.
  assert.equal(body.split('\n').filter((x) => x.startsWith('\t\t{')).length, 3)
})
test('an empty file is an empty canvas, and anything else is not touched', () => {
  assert.equal(readCanvas(' \n'), emptyCanvas)
  for (const bad of ['{"nodes":[', '[]', '"x"', '{"nodes":{}}', '{"nodes":[1]}', '{"edges":[null]}', 'null'])
    assert.equal(readCanvas(bad), undefined, bad)
})
test('what an agent leaves out is filled in, the same way every time', () => {
  const rough = {
    nodes: [
      { text: 'One' },
      { id: 7, text: 'Two' },
      { id: '7', text: 5 },
      card('placed', 300, 200),
      { url: 'https://example.com' },
      { type: 'text', text: 'x', width: -4, shape: 'star' }
    ],
    edges: [{ fromNode: 'n1', toNode: 7, toEnd: 'circle' }]
  }
  const canvas = read(rough)
  assert.deepEqual(
    canvas.nodes.map((x) => x.id),
    ['n1', '7', '7-2', 'placed', 'n5', 'n6']
  )
  assert.equal(at(canvas, 'n5').type, 'link')
  assert.equal(at(canvas, '7-2').text, '5')
  assert.equal(at(canvas, 'n6').shape, undefined)
  assert.deepEqual([at(canvas, 'placed').x, at(canvas, 'placed').y], [300, 200])
  assert.equal(canvas.edges[0].toNode, '7')
  assert.equal(canvas.edges[0].toEnd, undefined)
  // Nothing lies on anything else.
  for (const a of canvas.nodes)
    for (const b of canvas.nodes)
      assert(
        a === b ||
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y,
        a.id + b.id
      )
  assert.deepEqual(read(rough), canvas)
})
test('what is connected runs from left to right, also in a circle', () => {
  const items = ['a', 'b', 'c', 'd', 'alone'].map((id) => card(id))
  const link = (fromNode: string, toNode: string) => ({ fromNode, toNode })
  const spots = arrange(
    items,
    [link('a', 'b'), link('a', 'c'), link('b', 'd'), link('c', 'd'), link('d', 'a')],
    {
      x: 10,
      y: 20
    }
  )
  const x = (id: string) => spots.get(id)!.x
  assert(x('a') < x('b') && x('b') === x('c') && x('c') < x('d'))
  assert(spots.get('alone')!.y > spots.get('d')!.y)
  assert.equal(Math.min(...[...spots.values()].map((s) => s.x)), 10)
  // A very long chain does not run out of room.
  const long = Array.from({ length: 5000 }, (_, i) => card('n' + i))
  const chain = long.slice(1).map((n, i) => link('n' + i, n.id))
  assert.equal(arrange(long, chain, { x: 0, y: 0 }).get('n4999')!.x, 4999 * 200)
})
test('two sides that work on one canvas keep the work of both', () => {
  const base = read({
    nodes: [card('a'), card('b', 200), card('c', 400)],
    edges: [{ id: 'e', fromNode: 'a', toNode: 'b' }]
  })
  const mine: Canvas = { ...edit.move(base, ids('a'), 30, 0), ink: [{ id: 's', points: [0, 0, 5, 5] }] }
  let theirs = edit.alterNode(base, 'a', { text: 'new' })
  theirs = edit.remove(theirs, ids('c'))
  theirs = { ...theirs, nodes: [...theirs.nodes, card('d', 9, 9)] }
  const both = mergeCanvas(base, mine, theirs)
  assert.deepEqual([at(both, 'a').x, at(both, 'a').text], [30, 'new'])
  assert.deepEqual(
    both.nodes.map((x) => x.id),
    ['a', 'b', 'd']
  )
  assert.equal(both.ink.length, 1)
  assert.deepEqual(changedIds(mine, both), ['a', 'd'])
  // Mine wins where both changed one thing.
  const clash = mergeCanvas(
    base,
    edit.alterNode(base, 'b', { text: 'I' }),
    edit.alterNode(base, 'b', { text: 'they' })
  )
  assert.equal(at(clash, 'b').text, 'I')
  // What was worked on is not thrown away by the other side.
  assert(at(mergeCanvas(base, edit.move(base, ids('c'), 1, 1), edit.remove(base, ids('c'))), 'c'))
  // A line never points at what is gone.
  const line: Canvas = { ...base, edges: [...base.edges, { id: 'f', fromNode: 'b', toNode: 'c' }] }
  assert.deepEqual(
    mergeCanvas(base, line, edit.remove(base, ids('c'))).edges.map((x) => x.id),
    ['e']
  )
})
test('taking back a step leaves what an agent did in the meantime', () => {
  const before = read({ nodes: [card('a'), card('b', 200)] })
  const after = edit.move(before, ids('a'), 50, 0)
  const now = edit.alterNode(edit.alterNode(after, 'b', { text: 'agent' }), 'a', { text: 'agent' })
  const undone = mergeCanvas(after, now, before)
  assert.deepEqual([at(undone, 'a').x, at(undone, 'a').text, at(undone, 'b').text], [0, 'agent', 'agent'])
  assert.deepEqual(mergeCanvas(before, undone, after), now)
  const back = mergeCanvas(before, before, edit.restack(before, ids('a'), true))
  assert.deepEqual(
    back.nodes.map((x) => x.id),
    ['b', 'a']
  )
})
test('a group takes along what lies in it', () => {
  const canvas = read({
    nodes: [
      { id: 'g', type: 'group', x: 0, y: 0, width: 400, height: 300 },
      card('in', 20, 20),
      card('edge', 350, 20),
      card('out', 600, 20)
    ],
    ink: [
      { id: 's', points: [30, 200, 60, 220] },
      { id: 'far', points: [30, 200, 900, 220] }
    ]
  })
  const all = edit.moving(canvas, ids('g'))
  assert.deepEqual([...all].sort(), ['g', 'in', 's'])
  const next = edit.move(canvas, all, 10, 5)
  assert.deepEqual([at(next, 'in').x, at(next, 'edge').x], [30, 350])
  assert.deepEqual(next.ink[0].points, [40, 205, 70, 225])
  assert.deepEqual(
    edit.tops(canvas, ids('g', 'in', 'out')).map((x) => x.id),
    ['g', 'out']
  )
  const lined = edit.align(canvas, ids('g', 'in', 'out'), 'bottom')
  assert.deepEqual([at(lined, 'in').y, at(lined, 'out').y], [20, 240])
  const grouped = edit.group(canvas, ids('out'), 'new')
  assert.equal(grouped.nodes[0].id, 'new')
  assert.deepEqual(edit.ungroup(grouped, ids('new')), canvas)
})
test('cards are lined up and spread evenly', () => {
  const canvas = read({ nodes: [card('a', 0, 5), card('b', 130, 40, { width: 40 }), card('c', 500, 9)] })
  const three = ids('a', 'b', 'c')
  assert.deepEqual(
    edit.align(canvas, three, 'middle').nodes.map((x) => x.y),
    [23, 23, 23]
  )
  const even = edit.spread(canvas, three, 'x')
  assert.deepEqual(
    even.nodes.map((x) => x.x),
    [0, 280, 500]
  )
  assert.equal(edit.spread(canvas, ids('a', 'b'), 'x'), canvas)
  assert.equal(edit.align(canvas, ids('a'), 'left'), canvas)
})
test('a copy has names of its own and stays connected', () => {
  const canvas = read({
    nodes: [card('a'), card('b', 200), card('c', 400)],
    edges: [
      { id: 'e', fromNode: 'a', toNode: 'b' },
      { id: 'f', fromNode: 'b', toNode: 'c' }
    ]
  })
  let n = 0
  const made = edit.insert(canvas, edit.part(canvas, ids('a', 'b')), { x: 20, y: 20 }, () => 'new' + ++n)
  assert.equal(made.canvas.nodes.length, 5)
  assert.equal(made.canvas.edges.length, 3)
  const line = made.canvas.edges[2]
  assert.deepEqual([line.fromNode, line.toNode], made.ids)
  assert.deepEqual(edit.remove(canvas, ids('b')).edges, [])
})
test('a new card next to another one finds free room', () => {
  const canvas = read({ nodes: [card('a'), card('b', 190, 0)] })
  const spot = edit.beside(canvas, at(canvas, 'a'), { width: 100, height: 60 })
  assert.deepEqual(spot, { x: 190, y: 84 })
})
test('tidying up keeps a group together', () => {
  const canvas = read({
    nodes: [
      { id: 'g', type: 'group', x: 0, y: 0, width: 300, height: 200 },
      card('in', 20, 20),
      card('b', 10, 210)
    ],
    edges: [{ id: 'e', fromNode: 'in', toNode: 'b' }]
  })
  const next = edit.tidy(canvas)
  assert.deepEqual([at(next, 'in').x - at(next, 'g').x, at(next, 'in').y - at(next, 'g').y], [20, 20])
  assert(at(next, 'b').x >= at(next, 'g').x + 300)
})
test('lines leave on the sides that face each other', () => {
  const box = (x: number, y: number) => ({ x, y, width: 100, height: 60 })
  assert.deepEqual(lines.facing(box(0, 0), box(300, 20)), ['right', 'left'])
  assert.deepEqual(lines.facing(box(0, 0), box(20, -300)), ['top', 'bottom'])
  assert.equal(lines.nearestSide(box(0, 0), { x: 55, y: 70 }), 'bottom')
  assert.deepEqual(lines.portOf(box(0, 0), 'left'), { x: 0, y: 30 })
})
test('a stroke is drawn with few points and is found where it is', () => {
  const straight = Array.from({ length: 200 }, (_, i) => [i, i % 2 ? 0.2 : 0]).flat()
  assert.deepEqual(lines.lighter(straight, 0.8), [0, 0, 199, 0.2])
  const corner = [0, 0, 50, 0, 100, 0, 100, 50, 100, 100]
  assert.deepEqual(lines.lighter(corner, 0.8), [0, 0, 100, 0, 100, 100])
  assert(lines.touches({ points: corner }, { x: 104, y: 60 }, 5))
  assert(!lines.touches({ points: corner }, { x: 60, y: 60 }, 5))
  assert(lines.touches({ points: [5, 5] }, { x: 7, y: 5 }, 3))
  assert.deepEqual(lines.strokeBox({ points: corner }), { x: 0, y: 0, width: 100, height: 100 })
})
test('an agent is told the file, the names and how it is written', () => {
  const canvas = read({ nodes: [card('a', 0, 0, { text: 'Two\nlines' })] })
  const words = { lead: 'About {file}', chosen: 'These:', format: 'JSON Canvas' }
  assert.equal(
    canvasRequest('plans/$&.canvas', canvas, words),
    'About `plans/$&.canvas`\n\nThese:\n- `a` text: Two lines\n\nJSON Canvas'
  )
  assert(!canvasRequest('x', undefined, words).includes('These'))
})
