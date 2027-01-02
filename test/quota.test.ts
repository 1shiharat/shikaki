const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const { antigravityUsage, ampUsage, claudeLimit, claudeUsage, codexUsage, hermesUsage, kiloUsage } =
  require('../dist/main/agents/limits') as typeof import('../main/agents/limits')
const { joined, tells, tooOld } =
  require('../dist/main/agents/quota') as typeof import('../main/agents/quota')
type Allowance = import('../main/agents/limits').Allowance

const soon = '2031-01-05T19:00:00+00:00'
const at = Date.parse(soon)
const short = (x?: Allowance) => x?.limits.map((v) => [v.id, v.minutes, v.name, v.remaining, v.reset])

test('Claude Code: every limit, whatever its kind', () => {
  const answer = (limits: unknown[], more = {}) =>
    claudeUsage({
      subscription_type: 'max',
      rate_limits_available: true,
      rate_limits: { limits, seven_day: { utilization: 99, resets_at: soon }, ...more }
    })
  const found = answer([
    { kind: 'session', percent: 38, resets_at: soon },
    { kind: 'weekly_all', percent: 69, resets_at: soon },
    { kind: 'weekly_scoped', percent: 91, resets_at: soon, scope: { model: { display_name: 'Fable' } } },
    { kind: 'orbit_hours', percent: 5, resets_at: soon },
    { kind: 'weekly_scoped', resets_at: '1970-01-01T00:00:00Z', scope_key: 'garden' },
    'odd'
  ])
  assert.equal(found?.plan, 'Max')
  assert.deepEqual(short(found), [
    ['session', 300, undefined, 62, at],
    ['weekly_all', 10080, undefined, 31, at],
    ['weekly_scoped:fable', 10080, 'Fable', 9, at],
    ['orbit_hours', undefined, 'Orbit hours', 95, at],
    // Nothing is made up about what was not said.
    ['weekly_scoped:garden', 10080, 'garden', undefined, undefined]
  ])
  assert.deepEqual(
    found?.limits.map((v) => v.low),
    [false, false, true, false, false]
  )
  // Without the list, the single parts say the same under the same names.
  assert.deepEqual(
    short(
      answer([], {
        five_hour: { utilization: 38, resets_at: soon },
        extra_usage: { is_enabled: true, utilization: 50 },
        model_scoped: [{ display_name: 'Fable', utilization: 100, resets_at: soon }]
      })
    ),
    [
      ['weekly_all', 10080, undefined, 1, at],
      ['session', 300, undefined, 62, at],
      ['weekly_scoped:fable', 10080, 'Fable', 0, at]
    ]
  )
  assert.deepEqual(claudeUsage({ subscription_type: null, rate_limits_available: false }), {
    plan: undefined,
    limits: []
  })
  for (const broken of [undefined, null, 'x', {}, { rate_limits: [] }, { rate_limits: { limits: 'x' } }])
    assert.equal(claudeUsage(broken), undefined)
})
test('Claude Code: what comes with an answer', () => {
  const seconds = at / 1000
  const [one] = claudeLimit({
    status: 'allowed_warning',
    rateLimitType: 'seven_day',
    utilization: 0.75,
    resetsAt: seconds
  })
  assert.deepEqual(
    [one.id, one.minutes, one.remaining, one.reset, one.low],
    ['weekly_all', 10080, 25, at, true]
  )
  const windows = {
    five_hour: { utilization: 0.2, resetsAt: seconds },
    seven_day_fable: { utilization: 1, resetsAt: seconds },
    seven_day: {}
  }
  assert.deepEqual(
    claudeLimit({ status: 'allowed', rateLimitType: 'five_hour', unifiedWindows: windows }).map((v) => [
      v.id,
      v.name,
      v.remaining
    ]),
    [
      ['session', undefined, 80],
      ['weekly_scoped:fable', 'Fable', 0]
    ]
  )
  // Without a number there is nothing to show.
  assert.deepEqual(claudeLimit({ status: 'allowed', rateLimitType: 'five_hour', resetsAt: seconds }), [])
  const [stopped] = claudeLimit({ status: 'rejected', rateLimitType: 'five_hour', resetsAt: seconds })
  assert.deepEqual([stopped.id, stopped.blocked, stopped.remaining], ['session', true, undefined])
})
test('Codex: several limits, by what they are called and how long they last', () => {
  const part = (usedPercent: number, windowDurationMins?: number) => ({
    usedPercent,
    windowDurationMins,
    resetsAt: at / 1000
  })
  const codex = {
    limitId: 'codex',
    limitName: null,
    primary: part(30, 10080),
    secondary: null,
    planType: 'pro'
  }
  const found = codexUsage({
    rateLimits: codex,
    rateLimitsByLimitId: {
      codex,
      spark: {
        limitId: 'spark',
        limitName: 'Orbit Spark',
        primary: part(100, 300),
        secondary: part(4, 43200)
      }
    }
  })
  assert.equal(found?.plan, 'Pro')
  assert.deepEqual(short(found), [
    ['codex:primary', 10080, undefined, 70, at],
    ['spark:primary', 300, 'Orbit Spark', 0, at],
    ['spark:secondary', 43200, 'Orbit Spark', 96, at]
  ])
  // The shorter message about a change names the same parts.
  assert.deepEqual(short(codexUsage({ rateLimits: { ...codex, planType: null } })), [
    ['codex:primary', 10080, undefined, 70, at]
  ])
  const [plain] = codexUsage({ rateLimits: { primary: part(91), secondary: {} } })!.limits
  assert.deepEqual([plain.unit, plain.remaining, plain.low], ['primary', 9, true])
  for (const broken of [undefined, null, {}, { rateLimits: null }])
    assert.equal(codexUsage(broken), undefined)
})
test('Antigravity: groups, switched off parts and times that were never set', () => {
  const bucket = (
    id: string,
    window: string,
    remaining_fraction?: number,
    reset_time?: string,
    disabled = false
  ) => ({
    ...{ id, window, name: 'Made Up Limit Remaining', remaining_fraction, reset_time, disabled }
  })
  const answer = (groups: unknown, status = 'SUCCESS') => ({ status, command: { data: { groups } } })
  const found = antigravityUsage(
    answer([
      { name: 'Gemini Models', buckets: [bucket('a', 'weekly', 0.64, soon), bucket('b', '5h', 1)] },
      {
        name: 'Others',
        buckets: [
          bucket('c', 'weekly', 0, soon),
          bucket('d', '5h', 0.5, undefined, true),
          bucket('e', 'moon', 0.3)
        ]
      },
      {
        name: 'Third',
        buckets: [bucket('f', 'weekly', 0.5, '1970-01-01T00:00:00Z'), bucket('g', '5h', 1, soon, true)]
      }
    ])
  )
  assert.deepEqual(
    found?.limits.map((v) => [v.group, v.id, v.minutes, v.name, v.remaining, v.reset, v.blocked]),
    [
      ['Gemini Models', 'a', 10080, undefined, 64, at, false],
      ['Gemini Models', 'b', 300, undefined, 100, undefined, false],
      ['Others', 'c', 10080, undefined, 0, at, true],
      // It comes back together with the week.
      ['Others', 'd', 300, undefined, undefined, at, true],
      ['Others', 'e', undefined, 'Made Up Limit', 30, undefined, false],
      ['Third', 'f', 10080, undefined, 50, undefined, false]
    ]
  )
  for (const broken of [undefined, {}, answer(undefined), answer([], 'ERROR')])
    assert.equal(antigravityUsage(broken), undefined)
  assert.ok(tooOld('antigravity', '1.5.21') && tooOld('antigravity') && !tooOld('antigravity', '1.5.22'))
})
test('the other programs that print it', () => {
  assert.deepEqual(
    short(
      hermesUsage({ plan: 'plus', windows: [{ label: 'Weekly', used_percent: 40, resets_at: soon }, {}] })
    ),
    [['weekly', undefined, 'Weekly', 60, at]]
  )
  assert.deepEqual(hermesUsage({}), undefined)
  // It prints 0 when it could not find out, too.
  assert.equal(kiloUsage({ balance: 0 }), undefined)
  assert.deepEqual(kiloUsage({ email: 'somebody@example.org', balance: 12.5 })?.limits[0].remaining, 12.5)
  const amp = ampUsage(
    'Signed in as somebody@example.org (somebody)\nOrbit Free: 61% remaining today\nIndividual credits: $17.23 remaining - https://example.org\n'
  )
  assert.deepEqual(
    amp?.limits.map((v) => [v.unit, v.name, v.remaining]),
    [
      ['plan', 'Orbit Free', 61],
      ['money', 'Individual credits', 17.23]
    ]
  )
  assert.ok(!JSON.stringify(amp).includes('somebody'))
  assert.deepEqual(['claude', 'copilot', 'cursor', 'OpenAI', 'Google'].map(tells), [
    ...['ask', 'later', 'never', 'answer', 'never']
  ])
})
test('what comes with an answer only changes the parts it tells about', () => {
  const plan = (id: string, remaining: number, name?: string) => ({
    ...{ unit: 'plan' as const, id, remaining, name, minutes: 300, low: false, blocked: false }
  })
  const old = [plan('session', 90), plan('weekly_scoped:fable', 40, 'Fable')]
  const now = joined(old, [{ ...plan('session', 70), minutes: undefined }, plan('new', 5)])
  assert.deepEqual(
    now.map((v) => [v.id, v.remaining, v.minutes, v.name]),
    [
      ['session', 70, 300, undefined],
      ['weekly_scoped:fable', 40, 300, 'Fable'],
      ['new', 5, 300, undefined]
    ]
  )
  const vague = { unit: 'claude' as const, remaining: 6, low: true, blocked: false }
  assert.deepEqual(joined(old, [vague]), old)
  assert.deepEqual(joined([], [vague]), [vague])
})
test('an answer in an unknown shape is not an answer without a plan', () => {
  const part = { usedPercent: 91, windowDurationMins: 300 }
  for (const odd of [
    { rateLimits: { limitId: 'codex', primary: { usedPercent: '91' }, planType: 'pro' } },
    { rateLimits: { planType: 'business', primary: null, secondary: null, credits: { balance: '12' } } },
    { rateLimits: {}, rateLimitsByLimitId: { codex: {} } }
  ])
    assert.equal(codexUsage(odd), undefined, JSON.stringify(odd))
  // What can be read of it is shown.
  assert.equal(
    codexUsage({ rateLimits: { primary: part, secondary: { usedPercent: 'x' } } })?.limits.length,
    1
  )
  for (const groups of [
    [],
    [{ title: 'x', quota: [] }],
    [{ name: 'x', buckets: [{ id: 'a', window: '5h' }] }]
  ])
    assert.equal(antigravityUsage({ status: 'SUCCESS', command: { data: { groups } } }), undefined)
  assert.equal(hermesUsage({ plan: 'plus', windows: [] }), undefined)
  assert.equal(hermesUsage({ windows: [{ label: 'Weekly', used_percent: '40' }] }), undefined)
  assert.equal(
    claudeUsage({
      rate_limits_available: true,
      rate_limits: { limits: [{ kind: 'session', percent: 'x' }] }
    }),
    undefined
  )
})
