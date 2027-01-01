const {
  parentPort,
  workerData: { path, sid, q }
} = require('node:worker_threads')
import { DatabaseSync } from 'node:sqlite'
import { readable, type Handed } from '../../core/bots/handoff'
import { passage } from '../../core/text/find'
import type { Hit } from '../../shared/model'

const most = 100
const db = new DatabaseSync(path, { readOnly: true })
const hits: Hit[] = []
type Row = { id: number; role: string; body: string; provider: string | null; created: number }
// Only what somebody said. Steps on the way have no place of their own to go to.
const rows = db
  .prepare(
    "select id,role,body,provider,created from messages where sid=? and role in ('user','added','assistant','handoff') order by id desc"
  )
  .iterate(sid) as Iterable<Row>
for (const { id, role, body, provider, created } of rows) {
  const handed = role === 'handoff' ? (JSON.parse(body) as Handed) : undefined
  // In a room the name stands above it already.
  const found = passage(handed?.room ? (handed.answer ?? '') : handed ? readable(body) : body, q)
  if (!found) continue
  hits.push({
    id,
    at: created,
    who: handed ? { bot: handed.name } : role === 'assistant' ? { ai: provider ?? '' } : {},
    ...found
  })
  if (hits.length >= most) break
}
db.close()
parentPort.postMessage(hits)
