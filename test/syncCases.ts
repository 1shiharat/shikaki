// Keep the HTTP and desktop expectations in the operator's table.
const documentText = require('node:fs').readFileSync('docs/HOSTING.md', 'utf8') as string
const rows = [...documentText.matchAll(/^\| (\w+) \| (\d+) \| (yes|no) \| (\w+) \|/gm)]
require('node:assert/strict').deepEqual(rows.map((r) => r[1]).sort(), [
  'denied',
  'limited',
  'malformed',
  'revoked',
  'unavailable'
])
module.exports = Object.fromEntries(
  rows.map(([, name, status, retry, action]) => [
    name,
    { status: Number(status), retry: retry === 'yes', action }
  ])
)
