import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
const destination = resolve(process.argv[2] || 'out/hosting')
mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
mkdirSync(destination, { mode: 0o700 })
cpSync('hosting', destination, {
  recursive: true,
  filter: (file) => !/(?:connection\.json|\.login-key|operator\.txt|snapshot|setup$|rates$|lock$|progress$)/.test(file)
})
const code = randomBytes(24).toString('hex')
writeFileSync(destination + '/private/setup', createHash('sha256').update(code).digest('hex'), {
  mode: 0o600,
  flag: 'wx'
})
writeFileSync(destination + '.operator.txt', code, { mode: 0o600, flag: 'wx' })
console.log('Keep the adjacent .operator.txt file offline. Only public/ belongs under the document root.')
