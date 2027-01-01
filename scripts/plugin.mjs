import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { defineExtension } = require('../dist/shared/extension')
const { transform } = require('../dist/main/playbooks/extensions')
const { next } = require('../dist/main/sessions/jobs')
if (process.argv.length < 3) throw Error('npm run plugin -- examples/*.json')
for (const file of process.argv.slice(2)) {
  if (statSync(file).size > 64000) throw Error('64 KB')
  const e = defineExtension(JSON.parse(readFileSync(file, 'utf8')))
  if (e.schedule) next(e.schedule, Date.now())
  for (const op of [e.provider, e.tool]) if (typeof op === 'string') await transform(op, '{"sample":1}')
  console.log(e.name, e.permissions.join(', '))
}
