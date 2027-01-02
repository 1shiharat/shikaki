import { createWork } from '../work/repository'
import type { ChatMessage, GivenSkill, Thread } from '../../shared/model'
import { DatabaseSync } from 'node:sqlite'
type Kept = Omit<ChatMessage, 'skills'> & { skills: string | null }
/** A message for the window, which only has to know which skills went with it and not what was in them. */
export const shown = ({ skills, ...message }: Kept): ChatMessage => ({
  ...message,
  ...(skills && {
    skills: (JSON.parse(skills) as GivenSkill[]).map(({ files: _, ...x }) => x)
  })
})
function open(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);
 CREATE TABLE IF NOT EXISTS ai_usage(task INTEGER PRIMARY KEY, account TEXT, ts INTEGER, tokens INTEGER, cost REAL);
 CREATE INDEX IF NOT EXISTS ai_usage_account ON ai_usage(account,ts);
 CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY,root TEXT UNIQUE NOT NULL);
 CREATE TABLE IF NOT EXISTS threads(id INTEGER PRIMARY KEY,project INTEGER REFERENCES projects(id),title TEXT,provider TEXT, model TEXT DEFAULT '',effort TEXT DEFAULT '',remote TEXT,updated INTEGER);
 CREATE INDEX IF NOT EXISTS recent ON threads(updated DESC);
 CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,sid INTEGER REFERENCES threads(id),role TEXT,body TEXT,created INTEGER);
 CREATE INDEX IF NOT EXISTS history ON messages(sid,id);
 CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,sid INTEGER REFERENCES threads(id),body TEXT,files TEXT,state TEXT,job INTEGER,slot INTEGER,attempt INTEGER DEFAULT 0,ready INTEGER DEFAULT 0,unique(job,slot,attempt));
 CREATE INDEX IF NOT EXISTS pending ON tasks(state,sid,ready);
 CREATE TABLE IF NOT EXISTS turns(message INTEGER PRIMARY KEY,sid INTEGER,root TEXT,repo TEXT,before TEXT,after TEXT,head TEXT,shared INTEGER,files TEXT,more INTEGER DEFAULT 0,created INTEGER);
 CREATE INDEX IF NOT EXISTS turns_sid ON turns(sid,message);
 CREATE TABLE IF NOT EXISTS beside(sid INTEGER,id TEXT,kind TEXT,title TEXT,tool TEXT,aside INTEGER,state TEXT,started INTEGER,ended INTEGER,summary TEXT,output TEXT,tokens INTEGER,uses INTEGER DEFAULT 0,latest TEXT,PRIMARY KEY(sid,id));
 CREATE TABLE IF NOT EXISTS inner_steps(id INTEGER PRIMARY KEY,sid INTEGER,tool TEXT,key TEXT,role TEXT,body TEXT,created INTEGER);
 CREATE INDEX IF NOT EXISTS inner_steps_tool ON inner_steps(sid,tool,id);
 CREATE TABLE IF NOT EXISTS bot_items(id INTEGER PRIMARY KEY AUTOINCREMENT,bot INTEGER NOT NULL,sid INTEGER,title TEXT NOT NULL,note TEXT NOT NULL,state TEXT NOT NULL,question TEXT NOT NULL,choices TEXT NOT NULL,why TEXT NOT NULL,request TEXT NOT NULL,offered INTEGER NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS rooms(sid INTEGER PRIMARY KEY,bots TEXT NOT NULL,mode TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS handoffs(id INTEGER PRIMARY KEY AUTOINCREMENT,sid INTEGER NOT NULL,message INTEGER NOT NULL,bot INTEGER NOT NULL,work INTEGER NOT NULL,task INTEGER NOT NULL,back INTEGER,asker INTEGER,depth INTEGER NOT NULL,access TEXT,given TEXT NOT NULL,state TEXT NOT NULL,heard INTEGER NOT NULL,created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS handoffs_work ON handoffs(work,state);
 CREATE INDEX IF NOT EXISTS handoffs_task ON handoffs(task);
 CREATE INDEX IF NOT EXISTS handoffs_back ON handoffs(back);
 CREATE INDEX IF NOT EXISTS handoffs_sid ON handoffs(sid,bot);
 CREATE TABLE IF NOT EXISTS bots(id INTEGER PRIMARY KEY,name TEXT NOT NULL,hue TEXT NOT NULL,seed INTEGER NOT NULL,picture TEXT NOT NULL DEFAULT '',changed INTEGER NOT NULL DEFAULT 0,provider TEXT NOT NULL,model TEXT NOT NULL DEFAULT '',effort TEXT NOT NULL DEFAULT '',access TEXT NOT NULL,project INTEGER NOT NULL REFERENCES projects(id),paused INTEGER NOT NULL DEFAULT 0,notify TEXT NOT NULL DEFAULT '{}',home INTEGER REFERENCES threads(id),place INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS screens(id TEXT PRIMARY KEY,sid INTEGER NOT NULL,pane INTEGER NOT NULL,agent TEXT,task TEXT,at INTEGER NOT NULL,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS skills(id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL,tags TEXT NOT NULL,body TEXT NOT NULL,version INTEGER NOT NULL,enabled INTEGER NOT NULL,source TEXT NOT NULL,base TEXT NOT NULL DEFAULT '',adopted TEXT,created INTEGER NOT NULL,updated INTEGER NOT NULL,gone INTEGER);
 CREATE TABLE IF NOT EXISTS skill_versions(key TEXT PRIMARY KEY,skill TEXT NOT NULL,n INTEGER NOT NULL,author TEXT NOT NULL,note TEXT NOT NULL,files TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS skill_versions_skill ON skill_versions(skill,n);
 CREATE TABLE IF NOT EXISTS skill_places(key TEXT PRIMARY KEY,skill TEXT NOT NULL,spot TEXT NOT NULL,folder TEXT NOT NULL,version INTEGER NOT NULL,files TEXT NOT NULL,runs TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS skill_kept(id TEXT PRIMARY KEY,skill TEXT NOT NULL,spot TEXT NOT NULL,folder TEXT NOT NULL,paths TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS skill_uses(name TEXT PRIMARY KEY,times INTEGER NOT NULL,used INTEGER NOT NULL);
 INSERT INTO messages(sid,role,body,created) SELECT sid,'interrupted','',unixepoch()*1000 FROM tasks WHERE state='running';
 UPDATE tasks SET state='interrupted',files='[]' WHERE state='running';`)
  if (
    !db
      .prepare('pragma table_info(messages)')
      .all()
      .some((c) => c.name === 'provider')
  )
    db.exec('alter table messages add column provider text')
  if (
    !db
      .prepare('pragma table_info(messages)')
      .all()
      .some((c) => c.name === 'usage')
  )
    db.exec('alter table messages add column usage text')
  if (
    !db
      .prepare('pragma table_info(messages)')
      .all()
      .some((c) => c.name === 'skills')
  )
    db.exec('alter table messages add column skills text')
  for (const field of ['pinned', 'archived', 'unread'])
    if (
      !db
        .prepare('pragma table_info(threads)')
        .all()
        .some((c) => c.name === field)
    )
      db.exec('alter table threads add column ' + field + ' integer default 0')
  if (
    !db
      .prepare('pragma table_info(threads)')
      .all()
      .some((c) => c.name === 'created')
  )
    db.exec(`alter table threads add column created integer;
 update threads set created=coalesce((select created from messages where sid=threads.id order by id limit 1),updated)`)
  // A conversation of a bot, and why it exists. They stand with their bot and not among the others.
  if (
    !db
      .prepare('pragma table_info(threads)')
      .all()
      .some((c) => c.name === 'bot')
  )
    db.exec('alter table threads add column bot integer; alter table threads add column origin text')
  if (
    !db
      .prepare('pragma table_info(turns)')
      .all()
      .some((c) => c.name === 'more')
  )
    db.exec('alter table turns add column more integer default 0')
  if (
    !db
      .prepare('pragma table_info(turns)')
      .all()
      .some((c) => c.name === 'sizes')
  )
    db.exec('alter table turns add column sizes text')
  if (
    !db
      .prepare('pragma table_info(beside)')
      .all()
      .some((c) => c.name === 'flow')
  )
    db.exec('alter table beside add column flow text; alter table beside add column brief text')
  // The names of the skills the person chose for a bot.
  if (
    !db
      .prepare('pragma table_info(bots)')
      .all()
      .some((c) => c.name === 'skills')
  )
    db.exec("alter table bots add column skills text not null default '[]'")
  // The moment until which the person put something off.
  if (
    !db
      .prepare('pragma table_info(bot_items)')
      .all()
      .some((c) => c.name === 'until')
  )
    db.exec('alter table bot_items add column until integer')
  // What happened, when a request began because of it.
  if (
    !db
      .prepare('pragma table_info(tasks)')
      .all()
      .some((c) => c.name === 'cause')
  )
    db.exec('alter table tasks add column cause text')
  // Whether a request between bots began where nobody watched.
  if (
    !db
      .prepare('pragma table_info(handoffs)')
      .all()
      .some((c) => c.name === 'alone')
  )
    db.exec('alter table handoffs add column alone integer not null default 0')
  db.exec("update threads set title='' where trim(title)='*'")
  // Conversations from before this point keep the access they had. Later ones may edit from the start.
  db.exec("insert or ignore into settings values('accessSince',(select coalesce(max(id),0) from threads))")
  const get = <T = Record<string, unknown>>(sql: string, ...p: import('node:sqlite').SQLInputValue[]) =>
      db.prepare(sql).get(...p) as T,
    all = <T = Record<string, unknown>>(sql: string, ...p: import('node:sqlite').SQLInputValue[]) =>
      db.prepare(sql).all(...p) as T[],
    run = (sql: string, ...p: import('node:sqlite').SQLInputValue[]) =>
      db.prepare(sql).run(...p) as { lastInsertRowid: number; changes: number }
  const set = (k: string, v: unknown) =>
    run('insert or replace into settings values(?,?)', k, JSON.stringify(v))
  const setting = db.prepare('select v from settings where k=?')
  function read(key: string, fallback: string): string
  function read(key: string, fallback: number): number
  function read(key: string, fallback: boolean): boolean
  function read(key: string, fallback?: unknown): unknown
  function read(key: string, fallback?: unknown): unknown {
    const raw = setting.get(key)?.v
    if (raw == null) return fallback
    if (typeof raw !== 'string') throw Error('Invalid setting')
    let value: unknown
    try {
      value = JSON.parse(raw)
    } catch {
      // Parsing errors may contain fragments of credentials or message text.
      throw Error('Invalid setting')
    }
    if (value == null) return fallback
    if (fallback !== undefined && typeof fallback !== 'object' && typeof value !== typeof fallback)
      throw Error('Invalid setting')
    return value
  }
  function load<T>(key: string, schema: { parse(input: unknown): T }): T {
    const data = read(key)
    try {
      return schema.parse(data)
    } catch {
      throw Error('Invalid setting')
    }
  }
  function transaction<T>(fn: () => T): T {
    // A step of something larger succeeds or fails with the whole.
    if (db.isTransaction) return fn()
    db.exec('BEGIN IMMEDIATE')
    try {
      const r = fn()
      db.exec('COMMIT')
      return r
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw e
    }
  }
  const thread = (id: number): Thread =>
    get<Thread>('select t.*,root from threads t join projects p on p.id=t.project where t.id=?', id)
  const start = {
    /** Which AI a new conversation gets when nobody names one. */
    pick: () => ({
      provider: require('../agents/offline.js').available() ? 'offline' : 'local',
      model: '',
      effort: ''
    })
  }
  function create(project: number, named?: string, title = '') {
    const { provider, model, effort } = named ? { provider: named, model: '', effort: '' } : start.pick()
    const id = run(
      // A number is never given twice: what a window or a phone still keeps for a deleted one must not come back.
      `insert into threads(id,project,provider,model,effort,title,updated,created) values(max(
        coalesce((select max(id) from threads),0),
        coalesce((select cast(v as integer) from settings where k='lastThread'),0)
      )+1,?,?,?,?,?,?,?)`,
      project,
      provider,
      model,
      effort,
      title,
      Date.now(),
      Date.now()
    ).lastInsertRowid
    createWork({ set }, Number(id), provider, title)
    set('active', id)
    return id
  }
  function project(root: string) {
    run('insert or ignore into projects(root) values(?)', root)
    const id = get<{ id: number }>('select id from projects where root=?', root).id
    const sid =
      get<{ id: number }>(
        'select id from threads where project=? and archived=0 and bot is null and origin is null order by updated desc limit 1',
        id
      )?.id ?? create(id)
    set('active', sid)
    return sid
  }
  function add(
    sid: number,
    role: string,
    body: string,
    provider: string | null = null,
    /** The skills that went with it, so that they can go with it once more. */
    skills: GivenSkill[] = []
  ) {
    return run(
      'insert into messages(sid,role,body,created,provider,skills) values(?,?,?,?,?,?)',
      sid,
      role,
      body,
      Date.now(),
      provider,
      skills.length ? JSON.stringify(skills) : null
    ).lastInsertRowid
  }
  function history(sid: number, before = Number.MAX_SAFE_INTEGER, limit = 80) {
    return all<Kept>(
      'select * from messages where sid=? and id<? order by id desc limit ?',
      sid,
      before,
      limit
    )
      .map(shown)
      .reverse()
  }
  return { db, run, get, all, set, read, load, thread, start, create, project, add, history, transaction }
}
export { open }
