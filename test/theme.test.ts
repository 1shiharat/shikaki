const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const { density, former, renewed, light, dark, theme } =
  require('../dist/shared/theme') as typeof import('../shared/theme')

const own = { size: 17, space: 9, font: 'Georgia' }

test('a saved copy of a former default becomes the present one and keeps size, space and font', () => {
  assert.deepEqual(renewed({ ...former[0], ...own }), { ...light, ...own })
  assert.deepEqual(renewed({ ...former[1], ...own }), { ...dark, ...own })
  // The same colors in capitals and in another order are still the same theme.
  const loud = JSON.parse(
    JSON.stringify({ ...former[0], ...own }).replace(/#[a-f0-9]{6}/g, (x) => x.toUpperCase())
  )
  loud.terminal = Object.fromEntries(Object.entries(loud.terminal).reverse())
  assert.deepEqual(renewed(loud), { ...light, ...own })
  assert.ok(theme.safeParse(renewed({ ...former[0], ...own })).success)
})

test('one changed color, also of the terminal, leaves the whole theme alone', () => {
  const saved = { ...former[0], ...own }
  for (const key of ['bg', 'panel', 'fg', 'sub', 'rule', 'accent', 'soft'] as const) {
    const changed = { ...saved, [key]: '#123456' }
    assert.equal(renewed(changed), changed)
  }
  for (const key of Object.keys(saved.terminal)) {
    const changed = { ...saved, terminal: { ...saved.terminal, [key]: '#123456' } }
    assert.equal(renewed(changed), changed)
  }
  const { green, ...fewer } = saved.terminal
  assert.ok(green)
  const partial = { ...saved, terminal: fewer }
  assert.equal(renewed(partial), partial)
  assert.deepEqual(renewed({ ...light, ...own }), { ...light, ...own })
})

test('the spacing becomes a factor that leaves the usual one exactly as it is', () => {
  const close = (space: number, factor: number) => assert.ok(Math.abs(density(space) - factor) < 1e-9)
  assert.equal(density(12), 1)
  assert.equal(density(), 1)
  close(4, 0.6)
  close(8, 0.8)
  close(20, 1.3)
  close(28, 1.6)
  for (let space = 5; space <= 28; space++) assert.ok(density(space) > density(space - 1))
})
