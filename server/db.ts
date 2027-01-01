import { Pool } from 'pg'
import * as fs from 'node:fs'
import * as path from 'node:path'
export function schema() {
  const directory = path.join(__dirname, 'legacy')
  return fs
    .readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => fs.readFileSync(path.join(directory, name), 'utf8'))
    .join('\n')
}
function database(url: string) {
  const pool = new Pool({
    connectionString: url,
    max: 4,
    connectionTimeoutMillis: 4500,
    statement_timeout: 15000
  })
  pool.on('error', () => {})
  return {
    migrate: async () => {
      const client = await pool.connect()
      try {
        await client.query(schema())
      } finally {
        client.release(true)
      }
    },
    request: async (action: string, p: object) =>
      (await pool.query('select public.shikaki_rpc($1,$2) as value', [action, p])).rows[0].value,
    end: () => pool.end()
  }
}
export { database }
