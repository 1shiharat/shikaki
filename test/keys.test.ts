const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')

test('what is kept for a conversation has a name of its own', () => {
  const names = new Map<string, string>()
  for (const dir of ['main', 'shared', 'core'])
    for (const file of fs.readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts')) continue
      const text = fs.readFileSync(dir + '/' + file, 'utf8')
      for (const [, key, name] of text.matchAll(/const (\w+) = \(sid: number[^)]*\) => '([\w.]+:)' \+/g)) {
        assert.equal(names.get(name), undefined, `${key} in ${dir}/${file} keeps the same name: ${name}`)
        names.set(name, key)
      }
    }
  assert.ok(names.size >= 10, 'found ' + names.size)
})
