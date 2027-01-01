import path from 'node:path'
import { readImport } from '../../core/knowledge/collect'
import { ownKinds, type Memory, type Source } from '../../core/knowledge/model'
import { fits } from '../../core/knowledge/premise'
import { inputs, type Payload } from '../../shared/ipc'
import { placeOfBot } from '../../core/bots/bot'
import type { Kept, MemoryView, PlaceView, Unread } from '../../shared/knowledge'
import type { Thread } from '../../shared/model'
import type { Shell } from '../context'
import { canNotice, readHabits, type collector } from './collect'
import { readData, readFile } from './load'
import type { Reading } from './read'
import type { Knowledge } from './store'
import { kept } from './tell'
import { fetchPage } from './web'

type Change = Pick<PlaceView, 'unread' | 'added' | 'undone'>
const reasons = ['Locked', 'Unsupported', 'Too large', 'Sources full']
const reason = (e: unknown) => {
  const text = e instanceof Error ? e.message : ''
  return reasons.includes(text) || text.startsWith('HTTP') ? text : 'Unreadable'
}
export function knowledgeActions(
  { s, win, dialog }: Shell,
  base: Knowledge,
  learn: ReturnType<typeof collector>
) {
  const recent = (items: Memory[]) => items.slice(0, 30)
  const rootOf = ({ project, bot }: Pick<Payload<'place'>, 'project' | 'bot'>) => {
    if (bot) {
      if (!s.get('select 1 from bots where id=?', bot)) throw Error('Not found')
      return placeOfBot(bot)
    }
    const found = s.get<{ root: string } | undefined>('select root from projects where id=?', project ?? 0)
    if (!found) throw Error('Not found')
    return found.root
  }
  function view(root: string, change: Change = {}): PlaceView {
    const folder = base.folder(root)
    return {
      root: folder.place,
      projects: s
        .all<{ id: number; root: string }>('select id,root from projects')
        .filter((x) => base.placeOf(x.root) === folder.place)
        .map((x) => x.id),
      instructions: folder.instructions,
      versions: base.versions(folder.id),
      learning: folder.learning,
      memories: base.memories(folder.id),
      proposed: base.memories(folder.id, 'proposed'),
      gone: recent(base.memories(folder.id, 'gone')),
      changes: base.changes(folder.id),
      sources: base.sources(folder.id),
      dropped: base.sources(folder.id, true).slice(0, 30),
      whole: fits(kept(base, root), Date.now()),
      ...change
    }
  }
  /** Reads several documents one after the other. One that fails does not stop the others. */
  async function take(
    folder: number,
    files: { name: string; origin: string; read: () => Promise<Reading> }[]
  ) {
    const unread: Unread[] = []
    let added = 0
    for (const { name, origin, read } of files) {
      try {
        const { text, state, title } = await read()
        // The name of a file is what the person knows it by. Titles inside are often left from a template.
        const kind = origin.startsWith('https:') ? 'url' : 'file'
        base.document(folder, { kind, title: (kind === 'url' && title) || name, origin, text, state })
        added++
      } catch (e) {
        unread.push({ name, reason: reason(e) })
      }
    }
    return { unread, added }
  }
  const page = async (url: string) => {
    const { data, type, name } = await fetchPage(url)
    return { name, reading: await readData(name, data, type) }
  }
  async function reread(folder: number, { id, kind, origin, title }: Source): Promise<Change> {
    try {
      if (!origin || !['file', 'url'].includes(kind)) throw Error('Unsupported')
      const { text, state } = kind === 'url' ? (await page(origin)).reading : await readFile(origin)
      base.document(folder, { kind, title, origin, text, state }, id)
      return { added: 1 }
    } catch (e) {
      // The text from before stays. It is better than none.
      return { unread: [{ name: title, reason: reason(e) }] }
    }
  }
  async function change(root: string, c: Payload<'place'>['command']): Promise<Change> {
    const folder = base.folder(root)
    switch (c.do) {
      case 'get':
        return {}
      case 'instruct':
        base.instruct(folder, c.text)
        return {}
      case 'learn':
        base.learn(folder.id, c.mode)
        return {}
      case 'add':
        base.add(folder.id, { kind: c.kind, body: c.body, source: 'own' })
        return {}
      case 'keep':
        base.keep(folder.id, c.id, c)
        return {}
      case 'forget':
      case 'dismiss':
        base.put(folder.id, c.id, c.do === 'forget' ? 'gone' : 'dismissed')
        return {}
      case 'undo':
        return { undone: base.undo(folder.id, c.id) }
      case 'files': {
        const { canceled, filePaths } = await dialog.showOpenDialog(win, {
          properties: ['openFile', 'multiSelections'],
          ...(!root.startsWith('bot:') && { defaultPath: root })
        })
        if (canceled) return {}
        return take(
          folder.id,
          filePaths.map((x) => ({ name: path.basename(x), origin: x, read: () => readFile(x) }))
        )
      }
      case 'upload':
        return take(folder.id, [
          { name: c.name, origin: '', read: () => readData(c.name, Buffer.from(c.data)) }
        ])
      case 'url': {
        const { name, reading } = await page(c.url)
        return take(folder.id, [{ name, origin: c.url, read: () => Promise.resolve(reading) }])
      }
      case 'note':
        base.document(folder.id, { kind: 'note', title: c.title, origin: '', text: c.text, state: 'ready' })
        return { added: 1 }
      case 'answer': {
        const m = s.get<{ body: string; sid: number; title: string } | undefined>(
          "select body,sid,title from messages m join threads t on t.id=m.sid where m.id=? and role='assistant'",
          c.message
        )
        if (!m) throw Error('Not found')
        const origin = m.sid + ':' + c.message
        if (base.sources(folder.id).some((x) => x.origin === origin)) return { added: 0 }
        base.document(folder.id, { kind: 'answer', title: m.title, origin, text: m.body, state: 'ready' })
        return { added: 1 }
      }
      case 'source':
        base.set(folder.id, c.id, c)
        return {}
      case 'reread':
        return reread(folder.id, base.source(folder.id, c.id ?? 0))
      case 'drop':
      case 'bringBack':
        base.set(folder.id, c.id ?? 0, { gone: c.do === 'drop' })
        return {}
    }
  }
  function own(change: Pick<MemoryView, 'pushed' | 'known'> = {}): MemoryView {
    const memories = base.memories(null)
    return {
      memories,
      proposed: base.memories(null, 'proposed'),
      gone: recent(base.memories(null, 'gone')),
      used: memories.reduce((sum, x) => sum + x.body.length, 0),
      habits: readHabits(s),
      ...change
    }
  }
  function remember(c: Payload<'memory'>['command']): MemoryView {
    switch (c.do) {
      case 'get':
        return own()
      case 'add': {
        const { known, pushed } = base.add(null, { ...c, source: 'own' })
        return own({ pushed, known: +known })
      }
      case 'keep':
        return own({ pushed: base.keep(null, c.id, c) })
      case 'pin':
        base.pin(c.id, c.on)
        return own()
      case 'until':
        base.until(c.id, c.time)
        return own()
      case 'forget':
      case 'dismiss':
        base.put(null, c.id, c.do === 'forget' ? 'gone' : 'dismissed')
        return own()
      case 'learn':
        s.set('habits', { mode: c.mode, kinds: ownKinds.filter((x) => c.kinds.includes(x)) })
        return own()
      case 'take': {
        let pushed = 0
        let known = 0
        // All of it or nothing, so that the person never has to find out what is missing.
        s.transaction(() => {
          for (const x of c.items) {
            const result = base.add(null, { ...x, source: 'import' })
            pushed += result.pushed
            known += +result.known
          }
        })
        return own({ pushed, known })
      }
    }
  }
  return {
    place: [
      inputs.place,
      async ({ command, ...where }: Payload<'place'>) => {
        const root = rootOf(where)
        const changed = await change(root, command)
        return view(root, changed)
      }
    ] as const,
    placeText: [
      inputs.placeText,
      ({ id, ...where }: Payload<'placeText'>) => {
        const { body, title } = base.source(base.folder(rootOf(where)).id, id)
        return { title, body }
      }
    ] as const,
    memory: [inputs.memory, ({ command }: Payload<'memory'>) => remember(command)] as const,
    memoryDrafts: [
      inputs.memoryDrafts,
      ({ text }: Payload<'memoryDrafts'>) =>
        readImport(
          text,
          base.memories(null).map((x) => x.body)
        )
    ] as const,
    collect: [inputs.collect, ({ sid }: Payload<'collect'>) => learn.notice(sid)] as const
  }
}
/** What the conversation on screen starts with. */
export function keptFor(s: Shell['s'], base: Knowledge, t: Thread, bot = false): Kept {
  const folder = base.find(t.root)
  const count = (of: number | null, state: string) => base.memories(of, state).length
  return {
    instructed: !!folder?.instructions,
    sources: folder ? base.sources(folder.id).filter((x) => x.enabled && x.size).length : 0,
    memories: folder ? count(folder.id, 'kept') : 0,
    own: count(null, 'kept'),
    offered: folder ? count(folder.id, 'proposed') : 0,
    offeredOwn: count(null, 'proposed'),
    // A bot keeps what matters to it by itself.
    notices: canNotice(t.provider) && !bot
  }
}
