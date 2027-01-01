const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { install, verified } = require('../dist/main/agents/model') as typeof import('../main/agents/model')
test('Local AI is opt-in, bounded and verified before replacement', async () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'model-'))
  const target = path.join(dir, 'model.gguf'),
    source = path.join(dir, '資料 sample.gguf')
  const spec = {
    url: 'https://example.org/file',
    sha256: require('node:crypto').createHash('sha256').update('good').digest('hex'),
    size: 4
  }
  const { inputs } = require('../dist/shared/ipc')
  const previous = globalThis.fetch
  let calls = 0
  try {
    assert.ok(!inputs.installModel.safeParse({ source: 'download' }).success)
    assert.ok(!inputs.installModel.safeParse({ source: 'download', confirmed: true, url: spec.url }).success)
    globalThis.fetch = async () => {
      calls++
      return Object.defineProperty(new Response('good'), 'url', { value: spec.url })
    }
    fs.writeFileSync(source, 'good')
    await install(target, spec, source)
    for (const bytes of ['evil', 'oversize', '']) {
      fs.writeFileSync(source, bytes)
      await assert.rejects(install(target, spec, source))
      assert.equal(fs.readFileSync(target, 'utf8'), 'good')
    }
    assert.equal(calls, 0)
    await install(target, spec)
    assert.equal(calls, 1)
    assert.ok(await verified(target, spec))
    assert.equal(fs.readdirSync(dir).length, 2)
  } finally {
    globalThis.fetch = previous
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
