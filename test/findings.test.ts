const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { reportedFindings, reviewFindings } =
  require('../dist/core/text/findings.js') as typeof import('../core/text/findings')

test('Reads what a review of Codex found', () => {
  const found = reviewFindings(
    'The change breaks the totals.\n\nFull review comments:\n\n' +
      '- [P1] Divide by sixty — /work/hours.js:3-9\n  Every total doubles.\n\n  Half hours too.\n\n' +
      '- [P3] Name the unit — /work/with space/hours.js:12-12\n  Readers cannot tell.\n'
  )
  assert.deepEqual(found, {
    words: 'The change breaks the totals.',
    list: [
      {
        level: 1,
        title: 'Divide by sixty',
        file: '/work/hours.js',
        line: 3,
        body: 'Every total doubles.\n\nHalf hours too.'
      },
      {
        level: 3,
        title: 'Name the unit',
        file: '/work/with space/hours.js',
        line: 12,
        body: 'Readers cannot tell.'
      }
    ]
  })
  assert.equal(reviewFindings('Nothing to change.\n\n- a list — of things'), undefined)
  // Nothing that was written may get lost.
  assert.equal(reviewFindings('- [P1] One — a.js:1-1\n  Why.\nAnd a last word.'), undefined)
})
test('Reads what the review tool of Claude Code reports', () => {
  assert.deepEqual(
    reportedFindings({
      findings: [
        {
          file: 'a.js',
          line: 2,
          severity: 'nit',
          short_summary: 'Short',
          summary: 'Long',
          failure_scenario: 'Then'
        },
        { file: 'b.js', summary: 'Only this', line: 0 },
        null,
        { summary: 'No place' }
      ]
    }),
    [
      { level: 3, title: 'Short', file: 'a.js', line: 2, body: 'Long\n\nThen' },
      { level: undefined, title: 'Only this', file: 'b.js', line: undefined, body: '' }
    ]
  )
  assert.deepEqual(reportedFindings({ findings: [] }), [])
  assert.equal(reportedFindings({ level: 'low' }), undefined)
})
