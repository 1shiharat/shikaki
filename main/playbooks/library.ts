import { trustedRoot } from '../storage/trust'
import { currentMembership, usageBlocked } from '../organization/membership'
import { z } from 'zod'
import { rules } from '../../core/policy/rules'
import { runRemote } from './remote'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, promises as fs } from 'node:fs'
import { join } from 'node:path'
import { artifact, release, playbook, tool, type Artifact, type Release } from '../../core/playbooks/library'
import type { Shell, Store } from '../context'
import { plugin, theme, type Payload } from '../../shared/ipc'
import type { LibraryState } from '../../shared/playbooks/actions'
import { currentWork } from '../work/repository'
import { inside } from '../files/documents'
import { skillStore, type SkillRow } from '../skills/store'
import { evaluate } from '../policy/evaluate'
import { endpoint } from '../agents/api'
import { rpc } from '../agents/rpc'
import { vault } from '../agents/settings'
type Remote = ReturnType<typeof import('../organization/org').organization>['perform']
export function hash(entry: Artifact) {
  const { name, version, kind, description, body, permissions, work } = entry
  return createHash('sha256')
    .update(JSON.stringify([name, version, kind, description, body, permissions, work]))
    .digest('hex')
}
/** What no organization takes, because it may be a key written down. */
export const sensitive = /(?:password|secret|api[_-]?key|token)["\s]*[:=]|-----BEGIN|:\/\/[^\s/]+@/i
export function validateArtifact(data: Artifact): Artifact {
  const entry = artifact.parse(data)
  if (sensitive.test(entry.body)) throw Error('Sensitive data')
  const read = () => JSON.parse(entry.body)
  switch (entry.kind) {
    case 'theme':
      theme.parse(read())
      entry.permissions = ['theme']
      break
    case 'plugins': {
      const p = plugin.parse(read())
      if (p.name !== entry.name) throw Error('Name')
      entry.permissions = p.permissions
      break
    }
    case 'skill':
      entry.permissions = ['instructions']
      break
    case 'playbook':
      playbook.parse(read())
      entry.permissions = ['instructions']
      break
    case 'tool': {
      const spec = tool.parse(read())
      if (spec.kind !== 'stdio') {
        const target = new URL(endpoint(spec.url))
        if (target.search || target.hash) throw Error('Use a key reference')
        entry.permissions = ['network', target.origin]
      } else entry.permissions = ['executable', spec.command]
    }
  }
  return artifact.parse(entry)
}
/** What was made on this computer and is not under any rule of an organization. */
export const unmanaged = {
  eligible: true,
  author: 'local',
  state: 'published',
  mode: 'optional',
  audience: 'person',
  target: 'local',
  rollout: 100,
  installs: 0,
  rating: null
} as const
/**
 * A skill that is a folder stands on the shelf with its text. Whoever uses it also gets the files. It says which
 * one it is, so that it is never taken for another one with the same words.
 */
function asRelease(row: SkillRow): Release {
  const entry: Artifact = {
    name: row.name.slice(0, 120).trim(),
    version: row.version,
    kind: 'skill',
    description: row.description,
    body: row.body.trim().slice(0, 60000) || '-',
    permissions: ['instructions'],
    work: row.id
  }
  return { ...entry, ...unmanaged, digest: hash(entry) }
}
function verify(raw: unknown) {
  const entry = release.parse(raw)
  const checked = validateArtifact(
    artifact.parse(Object.fromEntries(Object.keys(artifact.shape).map((k) => [k, entry[k as keyof Release]])))
  )
  if (hash(checked) !== entry.digest || hash(entry) !== entry.digest) throw Error('File changed')
  return entry
}
export function scope(s: Store): string {
  return currentMembership(s)?.org || 'personal'
}
const tag = (entry: Artifact) => entry.kind + ':' + entry.name
export function personalAllowed(s: Store) {
  const policies = currentMembership(s)?.layers ?? []
  return (
    policies.every((layer) => layer.rules.personal !== false) &&
    s.load('personalPolicy', rules.optional())?.personal !== false
  )
}
export function personalPlugin(s: Store, name: string) {
  if (!personalAllowed(s)) return false
  const items: unknown = s.read('library:' + scope(s), [])
  const releases = release.array().safeParse(items)
  return (
    releases.success &&
    !releases.data.some(
      (item) =>
        item.kind === 'plugins' &&
        item.name === name &&
        item.eligible &&
        ['required', 'blocked'].includes(item.mode)
    )
  )
}
export function shelf(s: Store) {
  let damaged = 0
  function read(key: string) {
    const items: unknown = s.read(key, [])
    if (!Array.isArray(items)) {
      damaged++
      return []
    }
    return items.flatMap((item: unknown) => {
      try {
        return [verify(item)]
      } catch {
        damaged++
        return []
      }
    })
  }
  const local = read('myLibrary')
  const org = usageBlocked(s) ? [] : read('library:' + scope(s))
  const kept: string[] = s.load('installed:' + scope(s), z.array(z.string()).default([]))
  const folders = skillStore(s)
  const own = new Map(
    folders.all().flatMap((row) => {
      const item = asRelease(row)
      const parsed = release.safeParse(item)
      return parsed.success ? [[item.digest, { row, item: parsed.data }] as const] : []
    })
  )
  // A text that became a folder is shown as the folder only.
  const grown = folders.adopted()
  const active = [...kept, ...[...own].flatMap(([digest, x]) => (x.row.enabled ? [digest] : []))]
  const blocked = org.filter((v) => v.eligible && v.mode === 'blocked').map(tag)
  const allowed = personalAllowed(s)
  const personal = [
    ...local.filter((v) => v.kind !== 'skill' || !grown.has(v.name)),
    ...[...own.values()].map((x) => x.item)
  ]
    .filter((v) => !org.some((x) => x.digest === v.digest))
    .map((v) => ({
      ...v,
      eligible:
        v.eligible && allowed && !org.some((x) => x.eligible && x.mode === 'required' && tag(x) === tag(v))
    }))
  const entries = [...org, ...personal].map((v) => ({
    ...v,
    eligible: v.eligible && !blocked.includes(tag(v))
  }))
  return {
    entries,
    damaged,
    active,
    local: personal.map((x) => x.digest),
    /** What was chosen by its digest. Folders remember by themselves whether they are in use. */
    kept,
    /** Skills of this computer that still are a single text. */
    texts: new Set(personal.filter((x) => x.kind === 'skill' && !own.has(x.digest)).map((x) => x.digest)),
    own
  }
}
export function installed(s: Store) {
  const { entries, active } = shelf(s)
  return entries.filter(
    (v) => active.includes(v.digest) && v.eligible && v.state === 'published' && v.mode !== 'blocked'
  )
}
export function distribution(s: Store, items: unknown, tenant = scope(s)) {
  // One entry that cannot be read must not keep the others, or the whole report, from arriving.
  const list = z
    .array(z.unknown())
    .parse(items)
    .flatMap((item) => {
      try {
        return [verify(release.parse(item))]
      } catch {
        return []
      }
    })
  s.set('library:' + tenant, list)
}
export function library({ s, win, dialog }: Shell, perform: Remote) {
  return async ({ sid, command }: Payload<'library'>): Promise<LibraryState> => {
    const thread = s.thread(sid)
    trustedRoot(s, thread.root)
    const tenant = scope(s)
    const before = shelf(s)
    let extra: Partial<LibraryState> = {}
    if (command.action === 'discover') {
      const files = ['AGENTS.md', 'CLAUDE.md', '.mcp.json', 'mcp.json']
      for (const folder of ['.agents/skills', '.claude/skills', 'skills']) {
        if (existsSync(join(thread.root, folder)))
          for (const name of readdirSync(inside(thread.root, folder)).slice(0, 80))
            files.push(folder + '/' + name + '/SKILL.md')
      }
      extra.files = files.filter((file) => existsSync(join(thread.root, file)) && inside(thread.root, file))
    } else if ('artifact' in command) {
      const checked = validateArtifact(command.artifact)
      const digest = hash(checked)
      const preview: Release = { ...checked, ...unmanaged, digest }
      extra.preview = preview
      if (command.action === 'save') {
        if (before.entries.some((v) => tag(v) === tag(checked) && v.version === checked.version))
          throw Error('File changed')
        s.set('myLibrary', [...s.load('myLibrary', z.array(z.unknown()).default([])), preview])
      } else if (command.action === 'propose') {
        if (checked.work && (currentWork(s, sid).id !== checked.work || currentWork(s, sid).state !== 'done'))
          throw Error('Policy')
        distribution(s, (await perform('propose', { artifact: checked, hash: digest })).library)
      }
    } else if (['library', 'publish', 'feedback'].includes(command.action)) {
      const { action, ...payload } = command
      distribution(s, (await perform(action, payload)).library)
    } else if ('hash' in command) {
      const selected = verify(before.entries.find((v) => v.digest === command.hash))
      const id = selected.digest
      const personal = before.local.includes(id)
      const folder = before.own.get(id)?.row
      if (folder && ['enable', 'disable', 'forget'].includes(command.action)) {
        const folders = skillStore(s)
        if (command.action === 'forget') folders.drop(folder.id)
        else folders.enable(folder.id, command.action === 'enable')
      } else if (command.action === 'export') {
        const file = await dialog.showSaveDialog(win, {
          defaultPath: selected.kind + (selected.kind === 'skill' ? '.md' : '.json')
        })
        if (!file.canceled) await fs.writeFile(file.filePath!, selected.body, { mode: 0o600 })
      } else if (command.action === 'disable') {
        s.set(
          'installed:' + tenant,
          before.kept.filter((x) => x !== id)
        )
        s.set('toolKey:' + tenant + id, null)
      } else if (command.action === 'forget') {
        // Only what this computer made. A release of the organization is stopped by its publishers.
        if (!personal) throw Error('Policy')
        s.set(
          'myLibrary',
          s
            .load('myLibrary', z.array(z.unknown()).default([]))
            .filter((x) => release.safeParse(x).data?.digest !== id)
        )
        s.set(
          'installed:' + tenant,
          before.kept.filter((x) => x !== id)
        )
        s.set('toolKey:' + tenant + id, null)
      } else {
        if (!selected.eligible || selected.state !== 'published' || selected.mode === 'blocked')
          throw Error('Policy')
        const stdio =
          command.action === 'use' &&
          selected.kind === 'tool' &&
          tool.parse(JSON.parse(selected.body)).kind === 'stdio'
        const verdict = evaluate(
          s,
          thread.root,
          thread.provider,
          thread.model,
          false,
          selected.kind === 'tool' ? selected.name : '',
          undefined,
          personal,
          stdio
        )
        if (!verdict.allowed) throw Error('Policy')
        if (command.action === 'enable') {
          if (!personal) distribution(s, (await perform('feedback', { hash: id, rating: 0 })).library)
          if (tenant !== scope(s)) throw Error('Disconnected')
          s.set('installed:' + tenant, [
            ...before.kept.filter(
              (h) => !before.entries.some((v) => v.digest === h && tag(v) === tag(selected))
            ),
            id
          ])
        } else if (command.action === 'use') {
          if (!before.active.includes(id) || usageBlocked(s)) throw Error('Policy')
          if (selected.kind === 'playbook' || selected.kind === 'skill') {
            // A skill goes with one request, which knows it by itself.
            if (selected.kind === 'playbook')
              s.set('playbook:' + tenant + ':' + sid, selected.name + '@' + selected.version)
            extra.output = selected.body
          } else if (selected.kind === 'tool') {
            const spec = tool.parse(JSON.parse(selected.body))
            if (spec.kind === 'stdio') {
              if (!personal) throw Error('Local executable approval required')
              let output = ''
              await rpc(spec.command, spec.args, {
                thread,
                context: '',
                body: command.input || '*',
                images: [],
                files: [],
                mcp: true,
                signal: AbortSignal.timeout(15000),
                access: 'read',
                emit: (part) => {
                  output += part
                },
                ask: async (kind) => (kind === 'permission' ? 0 : null),
                plugin: async () => '',
                config: () => ({})
              })
              extra.output = output
            } else {
              if (verdict.sources.some((v) => v.rules.network === false)) throw Error('Policy')
              const secret = 'toolKey:' + tenant + id
              if (command.key) s.set(secret, vault(s).seal(command.key))
              const key = s.read(secret) ? vault(s).unseal(s.read(secret, '')) : ''
              extra.output = await runRemote(spec, key, command.input)
            }
          }
        }
      }
    }
    const { entries, damaged, active, local } = shelf(s)
    return { entries, damaged, active, local, ...extra }
  }
}
