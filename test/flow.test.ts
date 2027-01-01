const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { briefFlow, endFlow, flowPlan, mergeFlow } =
  require('../dist/core/work/flow.js') as typeof import('../core/work/flow')

test('A note that says less than is known takes nothing away', () => {
  let flow = mergeFlow(undefined, {
    name: 'two-sides',
    script: 'x',
    phases: [{ index: 1, title: 'Look' }],
    agents: [{ index: 1, label: 'rounding', phase: 1, state: 'running', id: 'a1' }]
  })
  flow = mergeFlow(flow, { agents: [{ index: 1, uses: 4 }] })
  flow = mergeFlow(flow, { name: undefined, run: 'wf_1', phases: [{ index: 2, title: 'Decide' }] })
  assert.equal(flow.name, 'two-sides')
  assert.equal(flow.run, 'wf_1')
  assert.deepEqual(
    flow.phases.map((x) => x.title),
    ['Look', 'Decide']
  )
  assert.deepEqual(flow.agents, [
    { index: 1, label: 'rounding', phase: 1, state: 'running', id: 'a1', uses: 4 }
  ])
})
test('A count of steps alone does not make an agent', () => {
  assert.deepEqual(mergeFlow(undefined, { agents: [{ index: 3, uses: 1 }] }).agents, [])
})
test('What was open when a run ended has stopped', () => {
  const flow = mergeFlow(undefined, {
    name: 'x',
    phases: [
      { index: 1, title: 'Look' },
      { index: 2, title: 'Decide' }
    ],
    agents: [
      { index: 1, label: 'a', phase: 1, state: 'done' },
      { index: 2, label: 'b', phase: 1, state: 'failed' },
      { index: 3, label: 'c', phase: 2, state: 'running' }
    ]
  })
  assert.deepEqual(briefFlow(flow), {
    name: 'x',
    phase: 'Decide',
    done: 1,
    failed: 1,
    total: 3,
    run: undefined
  })
  assert.deepEqual(
    endFlow(flow).agents.map((x) => x.state),
    ['done', 'failed', 'stopped']
  )
})
test('A script says what it will do before it runs', () => {
  const script = `// name: 'no'
export const meta = {
  phases: [{ title: "Look } here", detail: 'x' }, { title: \`Decide\` }],
  name: 'it\\'s',
  description: "One { two",
}
phase('Other')
agent({ name: 'not this' })`
  assert.deepEqual(flowPlan(script), { name: "it's", about: 'One { two', phases: ['Look } here', 'Decide'] })
  assert.equal(flowPlan('return 1'), undefined)
  assert.deepEqual(flowPlan("const meta = { name: 'open"), { name: '', about: '', phases: [] })
})

const { goalOrder, nextTime } = require('../dist/core/work/goal.js') as typeof import('../core/work/goal')

test('What is written about a goal is told from the goal itself', () => {
  assert.deepEqual(goalOrder('/goal clear'), { act: 'clear' })
  assert.deepEqual(goalOrder('/goal Resume'), { act: 'resume' })
  assert.deepEqual(goalOrder('/goal'), { act: 'show' })
  assert.deepEqual(goalOrder('/goal clear the queue\nand stop'), {
    act: 'set',
    text: 'clear the queue\nand stop'
  })
  assert.equal(goalOrder('/goalkeeper'), undefined)
  assert.equal(goalOrder('my /goal'), undefined)
})
test('The next moment follows from the usual five fields', () => {
  const at = (cron: string, from: string) => {
    const next = nextTime(cron, new Date(from).getTime())
    return next && new Date(next).toString().slice(0, 21)
  }
  assert.equal(at('*/5 * * * *', '2026-12-28T22:54:30'), 'Mon Dec 28 2026 22:55')
  assert.equal(at('*/5 * * * *', '2026-12-28T22:55:00'), 'Mon Dec 28 2026 23:00')
  assert.equal(at('0 9 * * 1-5', '2026-12-25T10:00:00'), 'Mon Dec 28 2026 09:00')
  assert.equal(at('30 8 1 * 7', '2026-12-28T10:00:00'), 'Fri Jan 01 2027 08:30')
  assert.equal(at('0 0 29 2 *', '2026-12-28T10:00:00'), 'Tue Feb 29 2028 00:00')
  assert.equal(at('15,45 8-10/2 * * *', '2026-12-28T08:20:00'), 'Mon Dec 28 2026 08:45')
  assert.equal(at('0 0 31 2 *', '2026-12-28T10:00:00'), undefined)
  assert.equal(at('soon', '2026-12-28T10:00:00'), undefined)
})
