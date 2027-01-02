import { readable } from '../../core/bots/handoff'
import { shown } from '../storage/store'
import { chosenKey, chosenTraits, unsent } from '../sessions/approved'
import { readFile as readWords } from '../knowledge/load'
import { trustedRoot } from '../storage/trust'
import { gitProgram } from '../system/launch'
import { review } from '../git/git'
import { worktrees } from '../git/worktrees'

import type { Workspace } from '../context'
import { limits } from '../../core/knowledge/model'
import { mostFiles } from '../../shared/attachments'
import { inputs, loopback, type Payload } from '../../shared/ipc'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { follower } from './follow'
import { checkRoom } from './waiting'
import { gather } from './gather'
import { further } from '../git/further'
import { tidy } from '../sessions/tidy'
import { terminals } from './terminals'
import { vault } from '../agents/settings'
import { commandService } from '../work/commands'
const exec = require('node:util').promisify(require('node:child_process').execFile)
import { inside, readFile, journal, keepPicture, saveFile } from './documents'
const projectCmd = async (root: string, cmd: string, args: string[]) =>
  (await exec(gitProgram(cmd), args, { windowsHide: true, cwd: root, timeout: 20000, maxBuffer: 4e6 })).stdout
function workspace({
  s,
  r,
  events,
  win,
  dialog,
  guard,
  identities,
  providers,
  give,
  own,
  waiting,
  chosen
}: Workspace) {
  const root = (p: { sid: number }) => trustedRoot(s, s.thread(p.sid).root)
  const git = (p: { sid: number }, ...a: string[]) => projectCmd(root(p), 'git', ['--no-pager', ...a])
  const service = commandService({ s, r, events })
  const terms = terminals({ s, win, events, guard, identities }, { ...service, vault: vault(s) })
  service.connect(terms.begin)
  own(terms)
  const files = follower((sid) => events('filesChanged', { sid }))
  win.on('closed', files.stop)
  return {
    ...journal(
      (sid) => root({ sid }),
      (f) => require('../platform.js').native('trash', f)
    ),
    list: [
      inputs.list,
      (p: Payload<'list'>) =>
        new Promise((resolve, reject) => {
          const w = new (require('node:worker_threads').Worker)(require.resolve('./lookup.js'), {
            workerData: { root: inside(root(p), p.file), list: true, q: '' }
          })
          w.once('message', resolve)
          w.once('error', reject)
        })
    ] as const,
    image: [
      inputs.image,
      async (p: Payload<'image'>) => {
        const file = inside(root(p), p.file),
          mime = path.extname(file).slice(1).toLowerCase().replace(/^jpg$/, 'jpeg')
        if (!['png', 'jpeg', 'gif', 'webp'].includes(mime)) throw Error('Image')
        const stat = await fs.promises.stat(file)
        if (!stat.isFile() || stat.size > 8000000) throw Error('8 MB')
        return 'data:image/' + mime + ';base64,' + (await fs.promises.readFile(file)).toString('base64')
      }
    ] as const,
    read: [inputs.read, (p: Payload<'read'>) => readFile(root(p), p.file)] as const,
    reading: [
      inputs.reading,
      async (p: Payload<'reading'>) => {
        try {
          const { text, state } = await readWords(inside(root(p), p.file))
          return { text: text.slice(0, limits.sourceText), state }
        } catch (e) {
          return { text: '', state: 'empty' as const, trouble: e instanceof Error ? e.message : 'Unreadable' }
        }
      }
    ] as const,
    fileStamp: [
      inputs.fileStamp,
      async (p: Payload<'fileStamp'>) => {
        const stat = await fs.promises.stat(inside(root(p), p.file), { bigint: true })
        return [stat.ino, stat.mtimeNs, stat.size].join('/')
      }
    ] as const,
    save: [inputs.save, (p: Payload<'save'>) => saveFile(root(p), p)] as const,
    keepPicture: [inputs.keepPicture, (p: Payload<'keepPicture'>) => keepPicture(root(p), p)] as const,
    ...further(s),
    ...review(s, (file) => require('../platform.js').native('trash', file)),
    ...worktrees({ s, r, providers, terminals: terms, prepare: service.prepare }),
    git: [
      inputs.git,
      async (p: Payload<'git'>) => ({
        status: await git(p, 'status', '-sb'),
        branches: (await git(p, 'branch', '--format=%(refname:short)')).trim().split('\n').filter(Boolean),
        diff: await git(p, 'diff', '--no-ext-diff', '--no-textconv', 'HEAD').catch(() =>
          git(p, 'diff', '--no-ext-diff', '--no-textconv')
        )
      })
    ] as const,
    branch: [
      inputs.branch,
      (p: Payload<'branch'>) => git(p, 'switch', ...(p.create ? ['-c'] : []), p.branch)
    ] as const,
    ...terms.actions,
    ...tidy({ s, r, terminals: terms }),
    ...gather({ s, win, dialog, events }),
    ...service.actions,
    attach: [
      inputs.attach,
      async (p: Payload<'attach'>) => {
        const d = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] })
        return d.filePaths.slice(0, mostFiles).map((f) => {
          const name = path.basename(f)
          if (!fs.statSync(f).isFile() || fs.statSync(f).size > 2e6) throw Error('2 MB')
          const buffer = fs.readFileSync(f),
            mime = {
              '.png': 'image/png',
              '.jpg': 'image/jpeg',
              '.jpeg': 'image/jpeg',
              '.webp': 'image/webp'
            }[path.extname(f).toLowerCase()]
          const data = buffer.toString(mime ? 'base64' : 'utf8')
          return { id: waiting.add(p.sid, { name, mime, data }), name, picture: !!mime }
        })
      }
    ] as const,
    outline: [
      inputs.outline,
      ({ sid }: Payload<'outline'>) =>
        s.all<import('../../shared/ipc').Heading>(
          `select m.id,substr(m.body,1,160) label,m.created,(
             select case n.role when 'assistant' then substr(n.body,1,240) end from messages n
             where n.sid=m.sid and n.id>m.id and n.role in ('user','added','assistant') order by n.id limit 1
           ) reply from messages m where m.sid=? and m.role in ('user','added') order by m.id desc limit 300`,
          sid
        )
    ] as const,
    jump: [
      inputs.jump,
      ({ sid, id }: Payload<'jump'>) =>
        s
          .all<Parameters<typeof shown>[0]>(
            'select * from messages where sid=? and id>=? order by id limit 80',
            sid,
            id
          )
          .map(shown)
    ] as const,
    revise: [
      inputs.revise,
      ({ sid, id, action }: Payload<'revise'>) => {
        if (action.kind === 'release') {
          r.release(sid)
          return true as const
        }
        if (r.steered.has(id)) throw Error('Queue changed')
        s.transaction(() => {
          const task = s.get<{ state: string; files: string }>(
            `select state,files from tasks where sid=? and id=? and job is null and ${unsent}`,
            sid,
            id
          )
          if (!task) throw Error('Queue changed')
          const editing = task.state === 'editing' || task.state === 'heldEditing'
          if (action.kind === 'move') {
            const ids = s
              .all<{ id: number }>(
                `select id from tasks where sid=? and ${unsent} and job is null order by min(ready,0),id`,
                sid
              )
              .map((t) => t.id)
            const at = ids.indexOf(action.target)
            if (at < 0) throw Error('Queue changed')
            ids.splice(ids.indexOf(id), 1)
            ids.splice(at, 0, id)
            ids.forEach((key, i) => s.run('update tasks set ready=? where id=?', i - ids.length, key))
          } else if (action.kind === 'now') {
            if (editing) throw Error('Queue changed')
          } else if (action.kind === 'edit') {
            if (editing) throw Error('Queue changed')
            s.run(
              "update tasks set state=case state when 'held' then 'heldEditing' else 'editing' end where id=?",
              id
            )
          } else {
            if (!editing) throw Error('Queue changed')
            if (action.kind === 'save') {
              const old = JSON.parse(task.files) as import('../../shared/model').Attachment[]
              const files = action.files.map((key) => {
                if (typeof key === 'number' && old[key]) return old[key]
                return waiting.read(sid, String(key))
              })
              checkRoom(files, s.thread(sid).provider)
              s.run('update tasks set body=?,files=? where id=?', action.body, JSON.stringify(files), id)
            }
            s.run(
              "update tasks set state=case state when 'heldEditing' then 'held' else 'queued' end where id=?",
              id
            )
          }
        })
        if (action.kind === 'save') waiting.sent(action.files.map(String))
        if (action.kind === 'now') r.hurry(sid, id)
        r.resume()
        return true as const
      }
    ] as const,
    lookup: [
      inputs.lookup,
      (p: Payload<'lookup'>) =>
        new Promise((resolve, reject) => {
          const w = new (require('node:worker_threads').Worker)(require.resolve('./lookup.js'), {
            workerData: { root: root(p), ...p }
          })
          w.once('message', resolve)
          w.once('error', reject)
        })
    ] as const,
    reference: [
      inputs.reference,
      async (p: Payload<'reference'>) => {
        const data = await readFile(root(p), p.file)
        return { id: waiting.add(p.sid, { name: p.file, data }), name: p.file }
      }
    ] as const,
    pasteText: [
      inputs.pasteText,
      (p: Payload<'pasteText'>) => {
        const file = { id: waiting.add(p.sid, { name: p.name, data: p.body }), name: p.name }
        events('attachImage', { sid: p.sid, file })
        return file
      }
    ] as const,
    followFiles: [
      inputs.followFiles,
      (p: Payload<'followFiles'>) => files.follow(p.sid, p.on ? root(p) : undefined)
    ] as const,
    paste: [
      inputs.paste,
      (p: Payload<'paste'>) => {
        const [prefix, data] = p.data.split(','),
          mime = prefix.slice(5, -7),
          name = (p.name ?? 'image') + '.' + mime.split('/')[1]
        // Only what has a name of its own can be spoken of by it.
        const id = waiting.add(p.sid, { name, mime, data, ...(p.name && { named: true }) })
        const file = { id, name, src: p.data, picture: true }
        if (p.capture) events('attachImage', { sid: p.sid, file })
        return file
      }
    ] as const,
    holdFiles: [inputs.holdFiles, (p: Payload<'holdFiles'>) => waiting.hold(p.ids)] as const,
    send: [
      inputs.send,
      async (p: Payload<'send'>) => {
        const added = p.files.map((id) => waiting.read(p.sid, id))
        checkRoom(added, p.bot ? '' : s.thread(p.sid).provider)
        const skills = p.skills?.length
          ? // A bot has an AI of its own, which is asked when its turn comes.
            await chosen(
              p.skills,
              p.bot === undefined ? { sid: p.sid, body: p.body, files: added } : undefined
            )
          : []
        const files = [...skills, ...added]
        if (!give(p, files)) r.enqueue(p.sid, p.body, files, null, null, p.interrupt)
        waiting.sent(p.files)
        return true as const
      }
    ] as const,
    cancel: [
      inputs.cancel,
      async (p: Payload<'cancel'>) => {
        if (!(await r.withdraw(p.sid, p.id))) throw Error('Queue changed')
        s.run(`delete from tasks where ${unsent} and id=? and sid=?`, p.id, p.sid)
      }
    ] as const,
    fork: [
      inputs.fork,
      (p: Payload<'fork'>) =>
        s.transaction(() => {
          const t = s.thread(p.sid),
            id = s.create(t.project, t.provider, '⑂ ' + t.title)
          s.run('update threads set model=?,effort=? where id=?', t.model, t.effort, id)
          // The copy of a conversation with a bot is one more conversation with it.
          s.run(
            "update threads set (bot,origin)=(select bot,case when bot is null then null else 'side' end from threads where id=?) where id=?",
            t.id,
            id
          )
          s.set(chosenKey(id, t.provider), s.load(chosenKey(p.sid, t.provider), chosenTraits))
          s.run(
            'insert into messages(sid,role,body,created,provider,usage,skills) select ?,role,body,created,provider,usage,skills from messages where sid=? and id<=? order by id',
            id,
            p.sid,
            p.until
          )
        })
    ] as const,
    history: [inputs.history, (p: Payload<'history'>) => s.history(p.sid, p.before)] as const,
    search: [
      inputs.search,
      (p: Payload<'search'>) =>
        new Promise((ok, no) => {
          const worker = new (require('node:worker_threads').Worker)(require.resolve('./search.js'), {
            workerData: { ...p, path: s.db.location() }
          })
          worker.once('message', ok)
          worker.once('error', no)
        })
    ] as const,
    export: [
      inputs.export,
      async (p: Payload<'export'>) => {
        const d = await dialog.showSaveDialog(win, { defaultPath: 'chat.md' })
        if (!d.canceled) {
          const temporary = path.join(path.dirname(d.filePath), '.shikaki-' + crypto.randomUUID() + '.tmp')
          const f = await fs.promises.open(temporary, 'wx', 0o600)
          try {
            try {
              let buffer = ''
              for (const m of s.db.prepare('select * from messages where sid=? order by id').iterate(p.sid)) {
                const body = m.role === 'handoff' ? readable(String(m.body)) : m.body
                buffer += '## ' + m.role + '\n\n' + body + '\n\n'
                if (buffer.length >= 65536) {
                  await f.writeFile(buffer)
                  buffer = ''
                }
              }
              if (buffer) await f.writeFile(buffer)
              await f.sync()
            } finally {
              await f.close()
            }
            await fs.promises.rename(temporary, d.filePath)
          } finally {
            await fs.promises.rm(temporary, { force: true })
          }
        }
      }
    ] as const
  }
}
export { workspace, inside, readFile, loopback }
