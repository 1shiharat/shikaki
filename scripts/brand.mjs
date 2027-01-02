import { sources } from './sources.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const rulesFile = new URL('./local-terms.mjs', import.meta.url)
const legacy = fs.existsSync(rulesFile) ? (await import(rulesFile.href)).legacy : null
if (!legacy) {
  if (fs.existsSync(new URL('./export.mjs', import.meta.url)) || process.argv[2] === '--source')
    throw Error('Missing distribution checks')
  process.exit(0)
}
let count = 0
function check(file, body) {
  if (!process.argv[2] && file === 'scripts/local-terms.mjs') return
  if (legacy.test(file + '\n' + body)) throw Error('Unexpected product name in ' + file)
  count++
}
if (process.argv[2] === '--source') {
  process.chdir(process.argv[3])
  for (const name of sources()) check(name, fs.readFileSync(name, 'utf8'))
} else if (process.argv[2]) {
  const root = process.argv[2],
    a = require('@electron/asar')
  check(path.basename(root), '')
  for (const file of fs.readdirSync(root, { recursive: true })) {
    const target = path.join(root, file)
    if (!fs.lstatSync(target).isFile()) continue
    if (file.endsWith('app.asar')) {
      for (const name of a.listPackage(target).map((k) => k.slice(1)))
        if (!a.statFile(target, name).files)
          check(name.replaceAll('\\', '/'), a.extractFile(target, name).toString())
    } else {
      let carry = ''
      for await (const part of fs.createReadStream(target, { encoding: 'utf8', highWaterMark: 1048576 })) {
        check(file, carry + part)
        carry = part.slice(-16)
      }
    }
  }
} else {
  if (fs.existsSync('out')) for (const name of fs.readdirSync('out', { recursive: true })) check(name, '')
  for (const f of sources()) check(f, fs.readFileSync(f, 'utf8'))
}
console.log('Brand checked', count)
