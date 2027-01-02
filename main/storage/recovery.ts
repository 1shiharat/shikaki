import { DatabaseSync } from 'node:sqlite'
import * as fs from 'node:fs'
import { open } from './store'
import { jobs } from '../sessions/jobs'
import type { Store } from '../context'
import { knowledge } from '../knowledge/store'
const tables = [
  'projects',
  'threads',
  'messages',
  'tasks',
  'settings',
  'jobs',
  'outbox',
  'turns',
  'bots',
  'bot_items',
  'handoffs',
  'rooms',
  'folders',
  'folder_versions',
  'memories',
  'memory_log',
  'skills',
  'skill_versions',
  'skill_places',
  'skill_kept',
  'skill_uses'
]
/** What earlier versions did not copy. */
const later = [
  'turns',
  'bots',
  'bot_items',
  'handoffs',
  'rooms',
  'folders',
  'folder_versions',
  'memories',
  'memory_log',
  'skills',
  'skill_versions',
  'skill_places',
  'skill_kept',
  'skill_uses'
]
function healthy(file: string) {
  let db
  try {
    db = new DatabaseSync(file, { readOnly: true })
    return db.prepare('pragma quick_check(1)').get()?.quick_check === 'ok'
  } catch (e) {
    if ([11, 26].includes((e as { errcode: number }).errcode)) return false
    throw e
  } finally {
    db?.close()
  }
}
function quarantine(file: string) {
  const suffix = '.damaged-' + Date.now()
  for (const ext of ['', '-wal', '-shm', '-journal'])
    if (fs.existsSync(file + ext)) fs.renameSync(file + ext, file + suffix + ext)
}
function attach(s: Store, file: string) {
  s.run('attach database ? as rescue', file + '.rescue')
}
export function recover(file: string) {
  if (!fs.existsSync(file) || healthy(file)) return { s: open(file), recovered: false }
  if (!fs.existsSync(file + '.rescue') || !healthy(file + '.rescue')) throw Error('Storage damaged')
  const tmp = file + '.restore-' + Date.now(),
    s = open(tmp)
  try {
    jobs(s)
    knowledge(s)
    s.db.exec('create table outbox(id text primary key,org text,event text)')
    attach(s, file)
    s.transaction(() => {
      // What a new database starts with must not stand in for what the copy knows, or lacks.
      s.run('delete from settings')
      for (const name of tables) {
        // The copy may come from an earlier version that had fewer columns.
        const columns = (table: string, schema = 'main') =>
          s.all<{ name: string }>(`select name from pragma_table_info(?,?)`, table, schema).map((x) => x.name)
        const copied = new Set(columns('copy_' + name, 'rescue'))
        if (!copied.size && later.includes(name)) continue
        const shared = columns(name).filter((x) => /^\w+$/.test(x) && copied.has(x))
        if (!shared.length) throw Error('Schema')
        s.run(`insert into ${name}(${shared}) select ${shared} from rescue.copy_${name}`)
      }
      s.run('update threads set created=updated where created is null')
      s.run('update jobs set paused=1')
      s.run("update tasks set state='interrupted' where state in ('queued','later')")
    })
  } finally {
    s.db.close()
  }
  quarantine(file)
  fs.renameSync(tmp, file)
  return { s: open(file), recovered: true }
}
// Row mirrors are maintained by the sole writer, including draft edits and queued work.
export function mirror(s: Store, file: string) {
  knowledge(s)
  if (fs.existsSync(file + '.rescue') && !healthy(file + '.rescue')) quarantine(file + '.rescue')
  attach(s, file)
  s.transaction(() => {
    for (const name of tables) {
      const fields = s.all<{ pk: number; name: string }>('pragma table_info(' + name + ')')
      const pk = fields.find((x) => x.pk)?.name
      if (!pk || fields.some((x) => !/^\w+$/.test(x.name))) throw Error('Schema')
      const copy = 'copy_' + name
      const vals = fields.map((x) => 'new.' + x.name).join(',')
      s.db.exec(`drop table if exists rescue.${copy};
 create table rescue.${copy} as select * from main.${name};
 create unique index rescue.i_${name} on ${copy}(${pk});
 create temp trigger add_${name} after insert on main.${name} begin
 delete from ${copy} where ${pk}=new.${pk};insert into ${copy} values(${vals});end;
 create temp trigger set_${name} after update on main.${name} begin
 delete from ${copy} where ${pk}=old.${pk};insert into ${copy} values(${vals});end;
 create temp trigger del_${name} after delete on main.${name} begin
 delete from ${copy} where ${pk}=old.${pk};end;`)
    }
  })
}
