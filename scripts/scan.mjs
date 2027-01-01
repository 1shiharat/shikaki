import { sources } from './sources.mjs'
import { readFileSync, lstatSync } from 'node:fs'
import { inspectSource } from './privacy.mjs'
import { unsafe } from './safety.mjs'
const files = sources()
for (const file of files) {
  if (lstatSync(file).isSymbolicLink()) throw Error(file)
  const bytes = readFileSync(file)
  inspectSource(file, bytes)
  if (file !== 'scripts/local-terms.mjs' && unsafe(file, bytes.toString('utf8'))) {
    console.error('Review before distribution:', file)
    process.exitCode = 1
  }
}
console.log('Scanned', files.length, 'files')
