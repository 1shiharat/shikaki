const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { startsProgram } = require('../dist/main/files/programs.js') as typeof import('../main/files/programs')

test('what may start something is told apart from what is only shown', () => {
  for (const name of ['go.command', 'Setup.EXE', 'x.app', 'run.sh', 'site.webloc'])
    assert.ok(startsProgram('/tmp/' + name, 0o644, 'darwin'), name)
  for (const name of ['notes.md', 'plan.xlsx', 'main.js', 'photo.png'])
    assert.ok(!startsProgram('/tmp/' + name, 0o755, 'darwin'), name)
  assert.ok(startsProgram('/tmp/tool', 0o755, 'linux'))
  assert.ok(!startsProgram('/tmp/LICENSE', 0o644, 'linux'))
  // Another system runs scripts that the others only show.
  assert.ok(startsProgram('C:\\x\\main.js', 0o666, 'win32'))
  assert.ok(!startsProgram('C:\\x\\tool', 0o777, 'win32'))
  for (const name of ['help.chm', 'x.application', 'x.appref-ms', 'x.msix'])
    assert.ok(startsProgram('C:\\x\\' + name, 0o666, 'win32'), name)
})
