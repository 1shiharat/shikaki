const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const { commandLine, executable, spareConsoles, terminalArgs, wrapped } =
  require('../dist/main/system/launch') as typeof import('../main/system/launch')
test('Windows launch keeps untrusted text out of shell parsing', () => {
  const wrapper = 'C:\\日本語 Path\\tool.cmd'
  const shim = commandLine(wrapper, ['a b', 'status'], true)
  assert.ok(shim.verbatim)
  assert.deepEqual(shim.args, ['/d', '/v:off', '/s', '/c', '""' + wrapper + '" "a b" "status""'])
  for (const arg of ['"', '%PATH%', 'a|b', '\n', '&', '!', '^', '<', '>'])
    assert.throws(() => commandLine(wrapper, [arg], true))
  const args = ['&', 'a b', 'a%']
  const script = wrapper + '.ps1'
  assert.deepEqual(commandLine(script, args, true).args, [
    '-NoProfile',
    '-NonInteractive',
    '-File',
    script,
    ...args
  ])
  assert.deepEqual(commandLine('app.exe', args, true).args, args)
  assert.equal(executable('../app'), undefined)
  assert.equal(commandLine('foo', args, false).file, 'foo')
})

test('What a package wrapper starts is found, and nothing is guessed', () => {
  const npm = (line: string, prog = 'node') =>
    `@ECHO off\r\nSETLOCAL\r\nIF EXIST "%dp0%\\${prog}.exe" (\r\n  SET "_prog=%dp0%\\${prog}.exe"\r\n) ELSE (\r\n  SET "_prog=${prog}"\r\n)\r\n${line}\r\n`
  const own = '"%dp0%\\node_modules\\a\\bin\\'
  assert.deepEqual(wrapped(own + 'a.exe"   %*\r\n'), {
    target: 'node_modules\\a\\bin\\a.exe',
    node: false,
    args: []
  })
  const script = 'node_modules\\a\\bin\\a.js'
  assert.deepEqual(
    wrapped(npm('endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  ' + own + 'a.js" %*')),
    { target: script, node: true, args: [] }
  )
  assert.deepEqual(wrapped(npm('"%_prog%" --no-warnings ' + own + 'a.js" %*'))?.args, ['--no-warnings'])
  const pnpm = '"%~dp0\\global\\5\\node_modules\\a\\cli.js" %*'
  assert.equal(
    wrapped(
      `@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe"  ${pnpm}\r\n) ELSE (\r\n  node  ${pnpm}\r\n)`
    )?.target,
    'global\\5\\node_modules\\a\\cli.js'
  )
  // Another interpreter, a second program or a script of cmd.exe itself.
  assert.equal(wrapped(npm('"%_prog%"  ' + own + 'a.js" %*', 'bun')), undefined)
  assert.equal(wrapped(own + 'a.exe" %*\r\n' + own + 'b.exe" %*'), undefined)
  assert.equal(wrapped(own + 'a.cmd" %*'), undefined)
  assert.equal(wrapped('@echo off\r\nset X=1\r\nrun %1'), undefined)
})

test('A command keeps its quotes for cmd.exe, and other programs get a list', () => {
  const cmd = 'C:\\Windows\\System32\\cmd.exe'
  assert.equal(terminalArgs([cmd, '/d', '/s', '/c', '"npm run "a b""'], true), '/d /s /c "npm run "a b""')
  assert.deepEqual(terminalArgs(['C:\\Git\\bin\\bash.exe', '--login'], true), ['--login'])
  assert.deepEqual(terminalArgs(['/bin/sh', '-c', 'a b'], false), ['-c', 'a b'])
})

test('Only consoles without a running terminal are ended', () => {
  const row = (pid: number, name: string) => ({ pid, name, born: '2027010212000' + pid })
  const rows = [row(4, 'cmd.exe'), row(3, 'conhost.exe'), row(1, 'conhost.exe'), row(5, 'git.exe')]
  assert.deepEqual(spareConsoles(rows, [4]), [1])
  assert.deepEqual(spareConsoles(rows, []), [1, 3])
  assert.deepEqual(spareConsoles([row(1, 'conhost.exe'), row(2, 'pwsh.exe')], [2]), [])
})

test('Editor preserves CRLF, UTF-8 BOM and external changes on deep paths', async () => {
  const fs = require('node:fs'),
    path = require('node:path')
  const { windowsName, retryLock, saveFile, readFile } =
    require('../dist/main/files/documents') as typeof import('../main/files/documents')
  for (const bad of ['nul.txt', 'x/CON', 'AUX.md', 'a.', 'x\\lpt3.txt', 'a:b'])
    assert.equal(windowsName(bad), false)
  let attempts = 0
  await retryLock(async () => {
    if (++attempts < 3) throw Object.assign(Error(), { code: 'EBUSY' })
  }, true)
  assert.equal(attempts, 3)
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'editor-'))
  try {
    const file = '資料 a/'.repeat(50) + 'a.txt',
      full = path.join(root, file)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, '\ufeffa\r\n')
    const original = await readFile(root, file)
    assert.equal(original, 'a\n')
    const save = () => saveFile(root, { sid: 1, file, original, body: 'b\n' })
    await save()
    assert.equal(fs.readFileSync(full, 'utf8'), '\ufeffb\r\n')
    await assert.rejects(save(), /changed/)
    assert.deepEqual(fs.readdirSync(path.dirname(full)), ['a.txt'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('Only local development URLs in terminal output produce port suggestions', () => {
  const { developmentPorts } = require('../dist/main/files/servers')
  assert.deepEqual(
    developmentPorts([
      'http://example.org:3001/ https://localhost:3002/ \x1b[34mhttp://localhost:3002/\x1b[0m',
      'http://127.0.0.1:99999 http://127.0.0.1:3000/'
    ]),
    [3002, 3000]
  )
  // So Windows shows an address below another line.
  assert.deepEqual(developmentPorts(['> node serve.js\x1b[6;1H\x1b[?25hhttp://localhost:4173/\r\n']), [4173])
  assert.deepEqual(
    developmentPorts(['localhost:22 http://localhost:22' + '@host http://localhost:80.test']),
    []
  )
})

test('Package filenames are bounded in UTF-8 without splitting characters', () => {
  const limit = require('../tools/utf8-limit')
  const prefix = 'a'.repeat(251)
  assert.equal(limit(prefix + '🌱x', 255), prefix + '🌱')
  assert.equal(limit(prefix + '🌱x', 254), prefix)
  assert.equal(limit('日本語', 5), '日')
  assert.equal(limit('abc', 0), '')
  assert.equal(limit('', 255), '')
  assert.throws(() => limit('x', -1))
})

test('a local model that lacks the libraries of Microsoft says what to install', () => {
  const { engineFault } = require('../dist/main/agents/offline.js') as typeof import('../main/agents/offline')
  for (const code of [3221225781, -1073741515])
    assert.match(engineFault(code, 'arm64'), /Visual C\+\+ Redistributable.*vc_redist\.arm64\.exe$/)
  assert.equal(engineFault(1), 'llama.cpp 1')
})

test('every shell that is offered can also be chosen', () => {
  const { terminalShells } =
    require('../dist/main/system/launch.js') as typeof import('../main/system/launch')
  const { inputs } = require('../dist/shared/ipc.js') as typeof import('../shared/ipc')
  for (const shell of Object.keys(terminalShells())) inputs.terminal.parse({ sid: 1, pane: 0, shell })
})
