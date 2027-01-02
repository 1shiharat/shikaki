const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { EventEmitter } = require('node:events') as typeof import('node:events')
const fs = require('node:fs') as typeof import('node:fs')
const { opened } = require('../dist/main/system/opened.js') as typeof import('../main/system/opened')
const { inviteLink } =
  require('../dist/shared/organization/invitation.js') as typeof import('../shared/organization/invitation')

const link = (code: string) =>
  inviteLink({ kind: 'Gateway', url: 'https://example.org', code: code.repeat(32) })

test('a link that opens the app stays until the page that shows it has it', () => {
  const app = new EventEmitter()
  const links = opened(app as unknown as Electron.App)
  const read = (taken?: string) => links.actions.openedLink[1]({ taken })
  let told = 0
  links.listen(() => told++)
  app.emit('open-url', { preventDefault() {} }, link('a1'))
  assert.deepEqual([read(), read(), told], [link('a1'), link('a1'), 1], 'turning back loses nothing')
  // While the app runs, Windows and Linux hand the words of the second start over, in any order.
  app.emit('second-instance', {}, ['C:\\Shikaki.exe', '--allow-file-access', '--', link('b2')])
  assert.equal(read(link('a1')), link('b2'), 'taking an earlier one leaves the later one')
  app.emit('second-instance', {}, ['C:\\Shikaki.exe'])
  app.emit('second-instance', {}, ['C:\\Shikaki.exe', '--', 'shikaki://join/other?code=1'])
  assert.equal(read(), link('b2'))
  assert.equal(read(link('b2')), '')
  const argv = process.argv
  try {
    process.argv = ['Shikaki.exe', '--', link('c3')]
    assert.equal(opened(new EventEmitter() as unknown as Electron.App).actions.openedLink[1]({}), link('c3'))
  } finally {
    process.argv = argv
  }
})

test('the installer for Windows registers links for this person, and removes only its own', () => {
  const script = fs.readFileSync('scripts/installer.nsh', 'utf8')
  const config = fs.readFileSync('electron-builder.yml', 'utf8')
  assert.match(config, /\nnsis:\n(?: .*\n)*? {2}include: scripts\/installer\.nsh\n/)
  const [install, remove] = script.split('!macro customUnInstall')
  // Nothing in a link may become an option of the app.
  assert.match(install, /'"\$appExe" -- "%1"'/)
  assert.match(install, /"URL Protocol" ""/)
  assert.doesNotMatch(script, /HKEY_LOCAL_MACHINE|HKLM|HKCR|HKEY_CLASSES_ROOT/)
  const check = remove.indexOf('${if} $0 == ')
  assert.ok(check > 0 && check < remove.indexOf('DeleteRegKey'))
})
