const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { aggregate, before, daysOf, monthEnd } =
  require('../dist/shared/organization/usage.js') as typeof import('../shared/organization/usage')

const row = {
  day: '2028-02-10',
  team: 'A',
  person: 'River',
  project: '1',
  provider: 'claude',
  model: 'opus',
  outcome: 'none',
  calls: 4,
  failures: 1,
  ms: 400,
  cost: 2,
  tokens: 100
}
const query = {
  axis: 'team' as const,
  from: '2028-02-08',
  until: '2028-02-10',
  filters: {},
  mine: false
}
const org = { name: 'Orbit', person: 'River' }

test('periods keep every day and compare with the same length before', () => {
  assert.deepEqual(before(query), { from: '2028-02-05', until: '2028-02-07' })
  assert.deepEqual(daysOf({ from: '2028-02-28', until: '2028-03-01' }), [
    '2028-02-28',
    '2028-02-29',
    '2028-03-01'
  ])
  assert.equal(monthEnd(10, new Date('2028-02-10T00:00:00Z')), 29)
})
test('a plain report answers by team, person and day without hiding unknown prices', () => {
  const rows = [
    row,
    { ...row, person: 'Sky', cost: null },
    { ...row, team: 'B', person: 'Sky' },
    { ...row, day: '2028-02-06', calls: 3 },
    { ...row, day: '2028-02-01' }
  ]
  const [a, b] = aggregate(rows, query, org).rows
  assert.deepEqual(
    [a.value, a.calls, a.active, a.retained, a.prior, a.cost, a.tokens],
    ['A', 8, 2, 1, 3, null, 200]
  )
  assert.deepEqual([b.value, b.cost, b.prior], ['B', 2, 0])
  assert.equal(aggregate(rows, { ...query, mine: true }, org).rows[0].calls, 4)
  assert.deepEqual(
    aggregate(rows, { ...query, axis: 'person', filters: { team: 'B' } }, org).rows.map((x) => x.name),
    ['Sky']
  )
  assert.equal(aggregate(rows, { ...query, axis: 'org' }, org).rows[0].name, 'Orbit')
  // A plain report has no departments, so it says nothing instead of guessing.
  assert.deepEqual(aggregate(rows, { ...query, axis: 'department' }, org).rows, [])
})
