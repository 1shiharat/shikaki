import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
const { SHIKAKI_CONFIG: file, SHIKAKI_PG_PASSWORD: password } = process.env
if (!file || !isAbsolute(file) || !password || password.length < 24)
  throw Error('Set an absolute SHIKAKI_CONFIG and a random SHIKAKI_PG_PASSWORD (24+ characters)')
const connection = {
  dsn: 'pgsql:host=db;dbname=postgres',
  user: 'postgres',
  password,
  vaultKey: randomBytes(32).toString('base64'),
  apps: {}
}
writeFileSync(file, JSON.stringify(connection, null, 2), { mode: 0o600, flag: 'wx' })
