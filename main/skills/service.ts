import * as fs from 'node:fs'
import { basename, join } from 'node:path'
import type { Release } from '../../core/playbooks/library'
import { readFront, setFront } from '../../core/skills/front'
import { joinTexts, withMarks } from '../../core/skills/lines'
import { changesOf, inOrder, joinFiles } from '../../core/skills/merge'
import { holdsSame, pack, packLimit, unpack } from '../../core/skills/pack'
import { checkEntries, folderName, limits, skillFile, type SkillEntry } from '../../core/skills/paths'
import { skillsIn } from '../../core/text/attached'
import { hasSecret } from '../../core/knowledge/collect'
import type { Payload } from '../../shared/ipc'
import type { Attachment, GivenSkill } from '../../shared/model'
import type {
  SkillCard,
  SkillClash,
  SkillDetail,
  SkillDraft,
  SkillFile,
  SkillReply,
  SkillSource,
  SkillVersion
} from '../../shared/skills'
import type { Shell } from '../context'
import { personalAllowed, scope, sensitive, shelf } from '../playbooks/library'
import { usageBlocked } from '../organization/membership'
import { zipOf } from './archive'
import { bringer, filesBelow, github, readPlain, runsIn, trustOf, type GitHub } from './bring'
import { placer } from './places'
import { givenFolder, tidyGiven, withSkills } from './send'
import { entriesOf, skillStore, type SkillRow } from './store'

const pictures: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif'
}
const sourceOf = (row: SkillRow) => JSON.parse(row.source) as SkillSource

/** Skills as folders: what the library, the composer and the agents need of them. */
export function skillService(
  { s, win, dialog }: Shell,
  options: {
    trash: (path: string) => Promise<unknown>
    /** Shows something where it lies, in the program the system has for that. */
    reveal?: (path: string) => Promise<unknown>
    github?: GitHub
    env?: NodeJS.ProcessEnv
    home?: string
  }
) {
  const store = skillStore(s)
  const places = placer(s, store, options.trash, options.env, options.home)
  const bring = bringer(store, () => {
    const { entries, texts } = shelf(s)
    return entries.filter((x) => texts.has(x.digest)).map((x) => ({ ref: x.digest, name: x.name }))
  })
  /** What lay in the folder of an AI when its changes were taken back and some of them had to be decided. */
  const left = new Map<string, SkillEntry[]>()

  /** The files of a release: a packed folder, or one text. */
  async function filesOf(body: string) {
    const packed = unpack(body)
    const files = packed?.files ?? [{ path: skillFile, text: body, program: false }]
    return Promise.all(files.map((x) => store.entry(x.path, x.text, x.program)))
  }
  type Shelves = ReturnType<typeof shelf>
  function card(list: Release[], shelves: Shelves): SkillCard {
    const uses = store.uses()
    const spots = places.spotsOf()
    // The one in use, or the newest that could be.
    const item =
      list.find((x) => shelves.active.includes(x.digest)) ??
      list.find((x) => x.eligible && x.state === 'published') ??
      list[0]
    const row = shelves.own.get(item.digest)?.row
    const mine = shelves.local.includes(item.digest)
    const last = row && store.version(row.id, row.version)
    const packed = row ? undefined : unpack(item.body)
    return {
      ref: row?.id ?? item.digest,
      ...(row && { id: row.id }),
      name: item.name,
      description: item.description || readFront(item.body).description,
      tags: row ? (JSON.parse(row.tags) as string[]) : readFront(item.body).tags,
      version: item.version,
      group: mine ? 'mine' : 'shared',
      author: last?.author ?? item.author,
      enabled: shelves.active.includes(item.digest),
      usable: item.eligible && item.state === 'published' && item.mode !== 'blocked',
      recommended: item.mode === 'recommended' || item.mode === 'required',
      files: last ? entriesOf(last.files).length : (packed?.files.length ?? 1),
      note: last?.note ?? packed?.note ?? '',
      created: row?.created ?? 0,
      updated: row?.updated ?? 0,
      times: uses.get(item.name)?.times ?? 0,
      used: uses.get(item.name)?.used ?? 0,
      placed: row ? (spots.get(row.id) ?? []) : []
    }
  }
  /** One card for each folder, and one for all versions of a text, those of the organization apart from the own. */
  function cards() {
    const shelves = shelf(s)
    const groups = new Map<string, Release[]>()
    for (const x of shelves.entries) {
      if (x.kind !== 'skill') continue
      const key = shelves.own.has(x.digest) ? x.digest : shelves.texts.has(x.digest) + ':' + x.name
      groups.set(key, [...(groups.get(key) ?? []), x])
    }
    return [...groups.values()].map((list) =>
      card(
        list.sort((a, b) => b.version - a.version),
        shelves
      )
    )
  }
  const own = (id: string, shelves: Shelves) => [...shelves.own.values()].find((x) => x.row.id === id)?.item
  /** All versions of a plain text, which has no other connection than its name. */
  const sameText = (item: Release, shelves: Shelves) =>
    shelves.entries
      .filter(
        (x) =>
          x.kind === 'skill' &&
          x.name === item.name &&
          !shelves.own.has(x.digest) &&
          shelves.texts.has(x.digest) === shelves.texts.has(item.digest)
      )
      .sort((a, b) => b.version - a.version)
  async function detail(ref: string): Promise<SkillDetail> {
    const shelves = shelf(s)
    const row = ref.length === 36 ? store.get(ref) : undefined
    const item = row
      ? own(row.id, shelves)
      : shelves.entries.find((x) => x.digest === ref && x.kind === 'skill')
    if (!item) throw Error('There is no such skill any more.')
    const versions: SkillVersion[] = row
      ? store.versions(row.id).map((x) => ({ ...x, files: entriesOf(x.files) }))
      : await Promise.all(
          sameText(item, shelves).map(async (x) => ({
            n: x.version,
            author: x.author,
            note: unpack(x.body)?.note ?? '',
            created: 0,
            files: await filesOf(x.body),
            hash: x.digest,
            state: x.state
          }))
        )
    const team: Team = row ? await teamOf(row, shelves) : {}
    const shownVersion = versions.find((x) => x.n === item.version) ?? versions[0]
    return {
      ...card([item], shelves),
      ...(row && { source: sourceOf(row) }),
      versions,
      ...(team.newer && {
        newer: {
          ref: team.newer.digest,
          version: team.newer.version,
          note: unpack(team.newer.body)?.note ?? ''
        }
      }),
      ...(team.apart && { apart: { ref: team.apart.digest, version: team.apart.version } }),
      runs: await runsIn(store, shownVersion.files)
    }
  }
  const released = (x: Release) =>
    x.kind === 'skill' && x.eligible && x.state === 'published' && x.mode !== 'blocked'
  const textsOf = async (files: SkillEntry[]) =>
    Promise.all(
      files.map(async ({ path, program, ...x }) => ({
        path,
        program,
        text: await store.readText({ path, program, ...x })
      }))
    )
  /**
   * How an own skill stands to the organization: the release it is in step with, a newer one, or one of its name
   * that it was never compared with. What was proposed from here and accepted comes back as a release. From then
   * on the two are in step, even when others went on since.
   */
  type Team = { base?: Release; newer?: Release; apart?: Release }
  async function teamOf(row: SkillRow, shelves = shelf(s)): Promise<Team> {
    const theirs = shelves.entries.filter((x) => x.kind === 'skill' && !shelves.local.includes(x.digest))
    let base = theirs.find((x) => x.digest === row.base)
    const all = theirs
      .filter((x) => x.name === (base?.name ?? row.name) && x.state !== 'review')
      .sort((a, b) => b.version - a.version)
    if (!all.length) return { base }
    const mine = await Promise.all(store.versions(row.id).map((x) => textsOf(entriesOf(x.files))))
    const known = all.find((x) =>
      mine.some((files) => {
        const texts = files.flatMap(({ text, ...y }) => (text === undefined ? [] : { ...y, text }))
        return texts.length === files.length && holdsSame(x.body, texts)
      })
    )
    if (known && known.digest !== row.base && (!base || known.version > base.version)) {
      store.follow(row.id, known.digest)
      base = known
    }
    const newest = all.find(released)
    if (!newest || newest.digest === base?.digest) return { base }
    if (!base) return { apart: newest }
    return newest.version > base.version ? { base, newer: newest } : { base }
  }
  async function follow(id: string, skip: boolean): Promise<SkillReply> {
    const row = store.get(id)
    const shelves = shelf(s)
    const { base, newer, apart } = await teamOf(row, shelves)
    const newest = newer ?? apart
    if (!newest) throw Error('File changed')
    if (skip) {
      store.follow(id, newest.digest)
      return { detail: await detail(id) }
    }
    const now = entriesOf(store.version(id, row.version).files)
    const joined = {
      from: row.version,
      base: newest.digest,
      // Without a common beginning everything that is not the same has to be decided.
      ...(await together(base ? await filesOf(base.body) : [], now, await filesOf(newest.body), [
        'v' + row.version,
        newest.author + ' v' + newest.version
      ]))
    }
    if (joined.clashes.length) return { joined }
    if (changesOf(now, joined.files).length)
      await store.save(id, {
        from: row.version,
        files: joined.files,
        note: '⇣ v' + newest.version,
        base: newest.digest
      })
    else store.follow(id, newest.digest)
    return { detail: await detail(id) }
  }
  /** The whole skill as one text, because that is what the library of an organization keeps. */
  async function offer(id: string, note: string): Promise<SkillReply> {
    const shelves = shelf(s)
    const row = store.get(id)
    const { base: known, newer, apart } = await teamOf(row, shelves)
    const files = entriesOf(store.version(id, row.version).files)
    // The library refuses more than what is asked about when saving, and here it can say where that is.
    const secrets = await secretsIn(files, (x) => hasSecret(x) || sensitive.test(JSON.stringify(x)))
    if (secrets.length) return { secrets }
    const theirs = shelves.entries.filter((x) => x.kind === 'skill' && !shelves.local.includes(x.digest))
    const base = known?.name === row.name ? known : undefined
    const texts = await textsOf(files)
    const binary = texts.filter((x) => x.text === undefined).map((x) => x.path)
    const body = binary.length
      ? '-'
      : pack({
          note,
          base: base?.digest ?? '',
          files: texts.map(({ path, text, program }) => ({ path, text: text!, program }))
        })
    const trouble = newer
      ? ('behind' as const)
      : apart
        ? ('apart' as const)
        : binary.length
          ? ('binary' as const)
          : body.length > packLimit
            ? ('large' as const)
            : undefined
    return {
      offer: {
        artifact: {
          kind: 'skill',
          name: row.name,
          description: row.description,
          body: trouble ? '-' : body,
          version: Math.max(0, ...theirs.filter((x) => x.name === row.name).map((x) => x.version)) + 1,
          permissions: ['instructions'],
          work: ''
        },
        changes: changesOf(base ? await filesOf(base.body) : [], files),
        ...(trouble && { trouble }),
        paths:
          trouble === 'large'
            ? [...files]
                .sort((a, b) => b.size - a.size)
                .slice(0, 3)
                .map((x) => x.path)
            : binary
      }
    }
  }
  /** Turns what was written in the window into files, and keeps the rest as it was. */
  const kept = (files: SkillDraft[]) =>
    Promise.all(files.map((x) => ('hash' in x ? x : store.entry(x.path, x.text, x.program))))
  /** A plain text of the library becomes a folder when it is changed for the first time. Nothing of it is lost. */
  async function grown(ref: string) {
    const shelves = shelf(s)
    const item = shelves.entries.find((x) => x.digest === ref && x.kind === 'skill')
    if (!item || !shelves.texts.has(ref)) throw Error('Policy')
    const all = sameText(item, shelves).filter((x, i, list) => list[i - 1]?.version !== x.version)
    return {
      version: all[0].version,
      name: item.name,
      description: item.description,
      enabled: all.some((x) => shelves.kept.includes(x.digest)),
      adopted: {
        name: item.name,
        versions: await Promise.all(
          all.map(async (x) => ({
            n: x.version,
            author: x.author,
            note: '',
            created: 0,
            files: await filesOf(x.body)
          }))
        )
      }
    }
  }
  async function secretsIn(files: SkillEntry[], test = hasSecret) {
    const out: { path: string; line: number }[] = []
    for (const x of files) {
      const text = await store.readText(x)
      if (!text || !test(text)) continue
      const line = text.split('\n').findIndex((y) => test(y))
      out.push({ path: x.path, line: Math.max(0, line) + 1 })
    }
    return out
  }
  /** Brings a change to what was saved meanwhile. What touches the same lines is left to the person. */
  async function together(
    base: SkillEntry[],
    ours: SkillEntry[],
    theirs: SkillEntry[],
    names: [string, string]
  ) {
    const { files, both } = joinFiles(base, ours, theirs)
    const clashes: SkillClash[] = []
    for (const x of both) {
      const [was, mine, other] = await Promise.all([x.base, x.ours, x.theirs].map((y) => store.readText(y)))
      const side = {
        path: x.path,
        ...(x.ours && { ours: { ...x.ours, path: x.path } }),
        ...(x.theirs && { theirs: { ...x.theirs, path: x.path } })
      }
      if (!x.ours || !x.theirs || mine === undefined || other === undefined) {
        clashes.push(side)
        continue
      }
      const pieces = joinTexts(was ?? '', mine, other)
      const program = x.ours.program === x.base?.program ? x.theirs.program : x.ours.program
      if (pieces.every((y) => y.kind === 'same'))
        files.push(
          await store.entry(x.path, pieces.map((y) => (y.kind === 'same' ? y.text : '')).join(''), program)
        )
      else clashes.push({ ...side, text: withMarks(pieces, ...names), program })
    }
    return { files: inOrder(files), clashes }
  }
  async function save(
    ref: string,
    from: number,
    drafts: SkillDraft[],
    note: string,
    sure: boolean,
    /** Both sides were joined, so it counts even if nothing of the other one was taken. */
    joined: boolean,
    base?: string
  ): Promise<SkillReply> {
    const files = inOrder(await kept(drafts))
    checkEntries(files)
    if (!files.every(store.holds)) throw Error('File')
    if (ref.length !== 36) {
      const { version, ...text } = await grown(ref)
      if (version !== from) throw Error('Saved meanwhile')
      if (!sure) {
        const secrets = await secretsIn(changed(text.adopted.versions[0].files, files))
        if (secrets.length) return { secrets }
      }
      const row = await store.add({ files, note, source: { kind: 'made' }, ...text })
      return { detail: await detail(row.id) }
    }
    const found = store.get(ref)
    const last = store.version(found.id, found.version)
    if (found.version !== from) return { joined: await caught(found, from, files) }
    if (!changesOf(entriesOf(last.files), files).length) {
      if (!joined) throw Error('No changes')
      if (base) store.follow(found.id, base)
      return { detail: await detail(found.id) }
    }
    if (!sure) {
      const secrets = await secretsIn(changed(entriesOf(last.files), files))
      if (secrets.length) return { secrets }
    }
    await store.save(found.id, { from, files, note, ...(base && { base }) })
    return { detail: await detail(found.id) }
  }
  /** Only what is new has to be looked through again. */
  const changed = (before: SkillEntry[], after: SkillEntry[]) => {
    const known = new Set(before.map((x) => x.path + x.hash))
    return after.filter((x) => !known.has(x.path + x.hash))
  }
  async function caught(row: SkillRow, from: number, ours: SkillEntry[]) {
    const base = entriesOf(store.version(row.id, from).files)
    const now = entriesOf(store.version(row.id, row.version).files)
    return { from: row.version, ...(await together(base, ours, now, ['draft', 'v' + row.version])) }
  }

  /** What stands for a skill in a request. The version is settled now, whatever is saved before it runs. */
  async function given(
    refs: string[],
    request?: { sid: number; body: string; files: Attachment[] }
  ): Promise<Attachment[]> {
    const shelves = shelf(s)
    const out: GivenSkill[] = []
    for (const ref of new Set(refs)) {
      const row = ref.length === 36 ? store.get(ref) : undefined
      const item = row
        ? own(ref, shelves)
        : shelves.entries.find((x) => x.digest === ref && x.kind === 'skill')
      if (!item || !allowed(item, shelves)) throw Error('Policy')
      out.push({
        ref,
        name: item.name,
        version: item.version,
        ...(!row && !shelves.local.includes(item.digest) && { shared: true }),
        files: row ? entriesOf(store.version(row.id, row.version).files) : await filesOf(item.body)
      })
    }
    const files = out.map((skill) => ({ name: skill.name, data: '', skill }))
    // Better said now, while it can still be changed, than when its turn comes.
    if (request) withSkills(s, s.thread(request.sid), [...files, ...request.files], request.body)
    return files
  }
  const allowed = (item: Release, shelves: ReturnType<typeof shelf>) => {
    const now = shelves.entries.find((x) => x.digest === item.digest)
    return !!now && now.eligible && now.state === 'published' && now.mode !== 'blocked' && !usageBlocked(s)
  }
  /** The rules may have changed while the request waited, so they are asked again when it runs. */
  function still(skill: GivenSkill) {
    const shelves = shelf(s)
    const item = own(skill.ref, shelves) ?? shelves.entries.find((x) => x.digest === skill.ref)
    if (item) return allowed(item, shelves)
    // It was deleted since. The person meant it when they sent it, unless the organization says otherwise.
    return (
      skill.ref.length === 36 &&
      !usageBlocked(s) &&
      personalAllowed(s) &&
      !shelves.entries.some(
        (x) => x.kind === 'skill' && x.name === skill.name && ['blocked', 'required'].includes(x.mode)
      )
    )
  }

  async function pick(what: 'files' | 'folder' | 'file' | 'archive', several: boolean) {
    const answer = await dialog.showOpenDialog(win, {
      properties:
        what === 'folder'
          ? ['openDirectory', 'showHiddenFiles']
          : ['openFile', 'showHiddenFiles', ...(several ? (['multiSelections'] as const) : [])],
      ...(what === 'archive' && {
        filters: [{ name: 'zip, tar', extensions: ['zip', 'skill', 'tar', 'gz', 'tgz', 'md'] }]
      })
    })
    return answer.canceled ? undefined : answer.filePaths
  }
  /** Files from the disk, as they will lie in the skill. A folder comes with its name. */
  async function add(paths: string[]): Promise<SkillReply> {
    const list = []
    for (const path of paths) {
      const stat = await fs.promises.lstat(path)
      if (stat.isDirectory())
        list.push(...(await filesBelow(path)).map((x) => ({ ...x, path: basename(path) + '/' + x.path })))
      else
        list.push({
          path: basename(path),
          kind: !stat.isFile()
            ? ('link' as const)
            : stat.size > limits.file
              ? ('large' as const)
              : ('file' as const),
          program: process.platform !== 'win32' && !!(stat.mode & 0o100),
          size: stat.size,
          read: () => readPlain(path)
        })
    }
    if (list.length > limits.files) throw Error('Too many files')
    const { entries, left: without } = await bring.keep(list)
    return { entries, left: without }
  }
  async function exportTo(ref: string, n: number | undefined, how: 'zip' | 'folder' | 'file', path?: string) {
    const skill = await detail(ref)
    const version = skill.versions.find((x) => x.n === (n ?? skill.version))
    if (!version) throw Error('There is no such version.')
    const name = folderName(skill.name)
    if (how === 'folder') {
      const [folder] = (
        await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
      ).filePaths
      if (!folder) return {}
      const to = join(folder, name)
      if (fs.existsSync(to)) throw Error('Folder exists')
      for (const x of version.files) {
        const file = join(to, ...x.path.split('/'))
        await fs.promises.mkdir(join(file, '..'), { recursive: true })
        await fs.promises.writeFile(file, await store.read(x.hash), {
          mode: x.program ? 0o755 : 0o644,
          flag: 'wx'
        })
      }
      return { kept: to }
    }
    const one = how === 'file' ? version.files.find((x) => x.path === path) : undefined
    if (how === 'file' && !one) throw Error('File')
    const answer = await dialog.showSaveDialog(win, {
      defaultPath: one ? basename(one.path) : name + '.zip'
    })
    if (answer.canceled || !answer.filePath) return {}
    const data = one
      ? await store.read(one.hash)
      : zipOf(
          await Promise.all(
            version.files.map(async (x) => ({
              path: name + '/' + x.path,
              data: await store.read(x.hash),
              program: x.program
            }))
          )
        )
    await fs.promises.writeFile(answer.filePath, data)
    return { kept: answer.filePath }
  }
  async function take(c: Extract<Payload<'skills'>, { do: 'take' }>): Promise<SkillReply> {
    const { source, packs } = await bring.fetch(
      c.stage,
      c.picks.map((x) => x.key)
    )
    const runs = packs.flatMap((x) =>
      x.runs.map((y) => ({ ...y, path: packs.length > 1 ? `${x.name}/${y.path}` : y.path }))
    )
    const sign = trustOf(
      c.stage,
      c.picks,
      runs,
      packs.map((x) => x.entries)
    )
    if (runs.length && c.trust !== sign) return { ask: { trust: sign, runs: runs } }
    // All of it is looked through first. Then either everything comes in or nothing.
    const steps: (() => string)[] = []
    for (const [i, pack] of packs.entries()) {
      const { into } = c.picks[i]
      const list = await withHead(pack)
      if (!into) {
        const found = await store.ready(list, pack.name)
        steps.push(() => store.insert(found, { name: pack.name, description: pack.description, source }).id)
      } else if (into.length === 36) {
        const row = store.get(into)
        const same = !changesOf(entriesOf(store.version(into, row.version).files), list).length
        const found = same ? undefined : await store.ready(list, row.name)
        if (found)
          steps.push(() => store.append(into, found, { from: row.version, note: source.from ?? '' }).id)
        else steps.push(() => into)
      } else {
        const { version: _version, ...text } = await grown(into)
        const found = await store.ready(list, text.name)
        steps.push(() => store.insert(found, { note: source.from ?? '', source, ...text }).id)
      }
    }
    const taken = s.transaction(() => steps.map((x) => x()))
    bring.leave(c.stage)
    return { taken, list: cards() }
    /** Without a name of its own a skill would lose the one it was shown under. */
    async function withHead({ entries, name }: { entries: SkillEntry[]; name: string }) {
      const main = entries.find((x) => x.path === skillFile)!
      const text = await store.readText(main)
      if (text === undefined || readFront(text).name) return entries
      const named = await store.entry(skillFile, setFront(text, { name }), main.program)
      return entries.map((x) => (x === main ? named : x))
    }
  }

  async function command(c: Payload<'skills'>): Promise<SkillReply> {
    switch (c.do) {
      case 'list':
        return { list: cards() }
      case 'open':
        return { detail: await detail(c.ref) }
      case 'file': {
        const data = await store.read(c.hash)
        const mime = pictures[c.path.split('.').pop()!.toLowerCase()]
        const text =
          (await store.readText({ path: c.path, hash: c.hash, size: data.length, program: false })) ??
          undefined
        const file: SkillFile = { size: data.length }
        if (text !== undefined) file.text = text
        if (mime && data.length < 12 * 1024 * 1024)
          file.image = `data:${mime};base64,${data.toString('base64')}`
        return { file }
      }
      case 'make': {
        const text = setFront(c.body, { name: c.name, description: c.description })
        const row = await store.add({
          files: [await store.entry(skillFile, text)],
          name: c.name,
          source: { kind: 'made' }
        })
        return { detail: await detail(row.id) }
      }
      case 'copy': {
        const from = await detail(c.ref)
        const files = from.versions.find((x) => x.n === from.version)!.files
        const main = files.find((x) => x.path === skillFile)!
        const text = (await store.readText(main)) ?? ''
        const named = await store.entry(
          skillFile,
          setFront(text, {
            name: store.free(from.name),
            ...(!readFront(text).description && { description: from.description })
          })
        )
        const row = await store.add({
          files: files.map((x) => (x === main ? named : x)),
          name: from.name,
          source: { kind: from.group === 'shared' ? 'organization' : 'copy', from: from.name },
          ...(from.group === 'shared' && { base: c.ref })
        })
        return { detail: await detail(row.id) }
      }
      case 'add':
        return add(c.paths)
      case 'pick': {
        const paths = await pick(c.what, c.what === 'files')
        if (!paths) return {}
        if (c.what !== 'archive') return add(paths)
        // The whole content is exchanged, so the folder around it is taken off.
        const stage = await bring.paths(paths)
        const [only, other] = stage.found
        if (other || only.trouble) throw Error(only.trouble ?? 'There is more than one skill in it.')
        const { packs } = await bring.fetch(stage.id, [only.key])
        bring.leave(stage.id)
        return { entries: packs[0].entries, left: only.left, runs: packs[0].runs }
      }
      case 'save': {
        if (c.base && !shelf(s).entries.some((x) => x.digest === c.base && x.kind === 'skill'))
          throw Error('File changed')
        const reply = await save(
          c.ref,
          c.from,
          c.files,
          c.note,
          c.sure,
          !!(c.spot || c.base || c.joined),
          c.base
        )
        const there = c.spot && left.get(c.ref + c.spot)
        if (reply.detail && c.spot && there)
          places.settle(c.ref, c.spot, there, reply.detail.versions[0].files)
        return reply
      }
      case 'follow':
        return follow(c.id, c.skip)
      case 'offer':
        return offer(c.id, c.note)
      case 'restore': {
        const row = store.get(c.id)
        const files = entriesOf(store.version(c.id, c.n).files)
        if (!changesOf(entriesOf(store.version(c.id, row.version).files), files).length)
          throw Error('No changes')
        await store.save(c.id, { from: row.version, files, note: '↺ v' + c.n })
        return { detail: await detail(c.id) }
      }
      case 'enable': {
        if (c.ref.length === 36) store.enable(c.ref, c.on)
        else {
          const { kept: list, entries, local } = shelf(s)
          const item = entries.find((x) => x.digest === c.ref && x.kind === 'skill')
          // Whoever uses something of the organization tells it so, which the library does.
          if (!item || !local.includes(c.ref) || (c.on && !item.eligible)) throw Error('Policy')
          const others = list.filter(
            (x) => !entries.some((y) => y.digest === x && y.kind === 'skill' && y.name === item.name)
          )
          s.set('installed:' + scope(s), c.on ? [...others, c.ref] : others)
        }
        return { list: cards(), detail: await detail(c.ref) }
      }
      case 'drop':
        store.drop(c.id)
        return { list: cards() }
      case 'back':
        store.back(c.id)
        return { list: cards() }
      case 'export':
        return exportTo(c.ref, c.n, c.how, c.path)
      case 'seen':
        return { seen: places.seen() }
      case 'look': {
        const { from } = c
        if (from.kind === 'paths') return { stage: await bring.paths(from.paths) }
        if (from.kind === 'text') return { stage: await bring.text(from.text) }
        if (from.kind === 'github') return { stage: await bring.github(from.url, options.github ?? github) }
        if (from.kind === 'pick') {
          const paths = await pick(from.folder ? 'folder' : 'archive', true)
          return paths ? { stage: await bring.paths(paths) } : {}
        }
        // Only what was offered: a name must not lead out of the folder.
        const names = places.seen().find((x) => x.spot === from.spot)?.names ?? []
        if (!from.names.every((x) => names.includes(x))) throw Error('File changed')
        return {
          stage: await bring.spot(
            from.spot,
            from.names.map((x) => join(places.folders[from.spot], x))
          )
        }
      }
      case 'take':
        return take(c)
      case 'leave':
        bring.leave(c.stage)
        return {}
      case 'places':
        return { places: await places.all(c.id), copies: places.copies(c.id) }
      case 'place':
        return places.place(c.id, c.spot, c.agreed, !!c.beside, c.trust)
      case 'unplace':
        return places.unplace(c.id, c.spot, c.sure)
      case 'putBack':
        return places.restore(c.copy)
      case 'throwAway':
        return places.throwAway(c.copy)
      case 'reveal':
        await options.reveal?.(places.copyAt(c.copy))
        return {}
      case 'bringBack': {
        const row = store.get(c.id)
        const { base, files, left: without } = await places.changed(c.id, c.spot)
        const now = entriesOf(store.version(c.id, row.version).files)
        const joined = {
          from: row.version,
          ...(await together(base, now, files, ['v' + row.version, c.spot]))
        }
        if (joined.clashes.length) {
          left.set(c.id + c.spot, files)
          return { joined, left: without }
        }
        if (changesOf(now, joined.files).length)
          await store.save(c.id, { from: row.version, files: joined.files, note: '← ' + c.spot })
        places.settle(c.id, c.spot, files, joined.files)
        return { detail: await detail(c.id), places: await places.all(c.id), left: without }
      }
    }
  }
  return {
    command,
    given,
    /** The folder agents may read in, and what goes into a request in the place of a name. */
    folder: givenFolder(s),
    spell(t: { id: number; provider: string }, files: Attachment[], body = '') {
      const chosen = skillsIn(files)
      if (!chosen.length) return files
      if (!chosen.every(still)) throw Error('Policy')
      const spelled = withSkills(s, t, files, body)
      for (const x of chosen) store.used(x.name)
      return spelled
    },
    async tidy() {
      await store.tidy()
      await places.tidy()
      await tidyGiven(s)
    }
  }
}
