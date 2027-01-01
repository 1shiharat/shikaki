const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const { arrange, asFrame, firstFrames, isPhone, nextFrame, screenOf, turned } =
  require('../dist/shared/frames.js') as typeof import('../shared/frames')

const inside = (spots: import('../shared/frames').Spot[], width: number, height: number) => {
  for (const { page } of spots) {
    assert.ok(page.x >= 0 && page.y >= 30, JSON.stringify(page))
    assert.ok(
      page.x + page.width <= width + 0.01 && page.y + page.height <= height + 0.01,
      JSON.stringify(page)
    )
  }
}
const apart = (spots: import('../shared/frames').Spot[]) => {
  for (const [i, a] of spots.entries())
    for (const b of spots.slice(i + 1))
      assert.ok(
        a.page.x + a.page.width <= b.page.x || a.page.y + a.page.height <= b.page.y - 30 + 0.01,
        JSON.stringify([a.page, b.page])
      )
}

test('screens of any size and number stay inside the area, apart from each other and in proportion', () => {
  const sets = [
    firstFrames(),
    [{ width: 390, height: 844 }],
    [
      { width: 1920, height: 1080 },
      { width: 768, height: 1024 },
      { width: 375, height: 667 }
    ],
    [
      { width: 390, height: 844 },
      { width: 844, height: 390 }
    ],
    [
      { width: 3840, height: 200 },
      { width: 200, height: 3840 }
    ]
  ]
  for (const frames of sets)
    for (const [width, height] of [
      [1500, 900],
      [700, 800],
      [380, 900],
      [900, 260]
    ]) {
      const spots = arrange(frames, { width, height })
      assert.equal(spots.length, frames.length)
      inside(spots, width, height)
      apart(spots)
      for (const [i, s] of spots.entries()) {
        assert.ok(s.scale > 0 && s.scale <= 1.0001)
        assert.ok(Math.abs(s.page.width / s.page.height - frames[i].width / frames[i].height) < 0.01)
      }
    }
})
test('a phone stays readable beside a desktop, and room it cannot use goes to the desktop', () => {
  const [desktop, phone] = arrange(firstFrames(), { width: 700, height: 800 })
  assert.ok(phone.scale > desktop.scale * 1.5)
  const wide = arrange(firstFrames(), { width: 1500, height: 600 })
  assert.ok(Math.abs(wide[1].page.height - (600 - 24 - 30)) < 0.01)
  assert.ok(wide[0].page.width > 850)
})
test('screens go below each other only when that shows clearly more', () => {
  const tall = arrange(
    [
      { width: 1440, height: 900 },
      { width: 1280, height: 800 }
    ],
    { width: 420, height: 900 }
  )
  assert.ok(tall[1].page.y > tall[0].page.y + tall[0].page.height)
  const row = arrange(firstFrames(), { width: 900, height: 700 })
  assert.equal(row[0].page.y, row[1].page.y)
})
test('an area without room gives screens without a size instead of failing', () => {
  for (const s of arrange(firstFrames(), { width: 10, height: 10 }))
    assert.ok(s.page.width === 0 && s.page.height === 0)
  assert.deepEqual(arrange([], { width: 500, height: 500 }), [])
})
test('a turned screen keeps its name and its kind', () => {
  const phone = { width: 390, height: 844 }
  assert.equal(screenOf(turned(phone)), 'phone')
  assert.equal(isPhone(turned(phone)), true)
  assert.equal(isPhone({ width: 768, height: 1024 }), false)
  assert.equal(screenOf({ width: 400, height: 844 }), undefined)
})
test('a new screen is of a kind that is missing, and sizes from storage are checked', () => {
  assert.equal(screenOf(nextFrame(firstFrames())), 'tablet')
  assert.equal(screenOf(nextFrame([{ width: 1440, height: 900 }])), 'phone')
  assert.deepEqual(asFrame({ width: 500, height: 600, more: 1 }), { width: 500, height: 600 })
  for (const bad of [
    null,
    'x',
    {},
    { width: 100, height: 600 },
    { width: 500.5, height: 600 },
    { width: 1e9, height: 600 }
  ])
    assert.equal(asFrame(bad), undefined)
})
