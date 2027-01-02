const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')

const dir = path.join(__dirname, '../renderer/styles')
/** Parts that two sheets describe on purpose. */
const shared = ['browserPane', 'code', 'formPair', 'inlineForm', 'libraryPage', 'pickList']

test('A part of the page has its name for itself, so that no sheet changes the part of another', () => {
  const homes = new Map<string, Set<string>>()
  // The base gives way to every other sheet, and the one for motion speaks of them all.
  for (const name of fs.readdirSync(dir).filter((x) => x.endsWith('.css') && !/^(base|motion)\./.test(x))) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8').replace(/\/\*[^]*?\*\//g, '')
    for (const [, list] of text.matchAll(/^(\.[^{}@;]+)\{/gm))
      for (const one of list.split(',')) {
        const part = /^\.([\w-]+)$/.exec(one.trim())?.[1]
        if (part) homes.set(part, (homes.get(part) ?? new Set()).add(name))
      }
  }
  assert.ok(homes.size > 500)
  const twice = [...homes].filter(([part, names]) => names.size > 1 && !shared.includes(part))
  assert.deepEqual(
    twice.map(([part, names]) => [part, ...names]),
    []
  )
})
