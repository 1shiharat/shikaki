import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { sources } from './sources.mjs'
const require = createRequire(import.meta.url)
const accepted = new Set([
  'MIT',
  'MIT-0',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'Python-2.0',
  'BlueOak-1.0.0',
  'Apache-2.0'
])
const selections = new Map([
  ['(MIT OR EUPL-1.1+)', 'MIT'],
  ['(BSD-3-Clause OR GPL-2.0)', 'BSD-3-Clause'],
  ['WTFPL OR ISC', 'ISC'],
  ['(MIT OR CC0-1.0)', 'MIT']
])
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages
/** Small stand-ins kept in this repository. */
const links = {
  'node_modules/truncate-utf8-bytes': 'tools/utf8-limit',
  'node_modules/@napi-rs/canvas': 'tools/no-canvas'
}
/** Subsets of LINE Seed JP for the website. The license has to travel with them. */
const websiteFonts = new Set(['site/regular.woff2', 'site/bold.woff2'])
assert.match(fs.readFileSync('site/OFL.txt', 'utf8'), /LY Corporation[\s\S]+SIL Open Font License, Version 1\.1/)
let shipped = 0,
  tools = 0
for (const [name, info] of Object.entries(lock)) {
  if (info.link) {
    assert.equal(info.resolved, links[name])
    continue
  }
  assert.ok(accepted.has(selections.get(info.license) || info.license), 'Review license for ' + name)
  if (!name) continue
  if (name.startsWith('node_modules/')) {
    assert.match(info.resolved, /^https:\/\/registry\.npmjs\.org\//)
    assert.match(info.integrity, /^sha512-/)
  }
  if (info.dev && !['node_modules/electron', 'node_modules/pdfjs-dist'].includes(name)) tools++
  else shipped++
}
const sanitize = createRequire(require.resolve('sanitize-filename'))
assert.equal(
  fs.realpathSync(sanitize.resolve('truncate-utf8-bytes')),
  fs.realpathSync(path.resolve('tools/utf8-limit/index.js'))
)
for (const file of sources()) {
  if (!websiteFonts.has(file))
    assert.doesNotMatch(file, /\.(?:woff2?|eot|ttf|otf|wav|mp3|ogg|m4a|gguf|bin|exe|dll|node|dylib|so|zip|jar|wasm)$/i)
  if (/\.(?:jpe?g|gif|svg|webp|png|ico)$/i.test(file))
    assert.match(
      file,
      /^(assets\/(?:icon\.png|(?:icon|mark|mark-dark)\.svg)|docs\/images\/[\w/-]+\.(?:png|jpg)|site\/(?:icon\.svg|share-(?:en|ja)\.png))$/
    )
}
execFileSync(process.execPath, ['scripts/notices.mjs', '--check'], { stdio: 'inherit' })
console.log(
  'Reviewed lockfile expressions:',
  shipped,
  'runtime packages including Electron,',
  tools,
  'development entries'
)
