const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const { commandLine, executable } =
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
