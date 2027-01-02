import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { z } from 'zod'
import { launchAgent, stopAgent } from '../system/launch'
import type { Start } from './rpc'

/** Where it will work, which decides what files it reads its settings from. */
export type Place = { program: string; root: string; signal: AbortSignal }
type Loose = Record<string, unknown>
const verdict = z.enum(['ask', 'allow', 'deny'])
const rules = z.record(z.string(), z.union([verdict, z.record(z.string(), verdict)]))
type Rules = z.infer<typeof rules>
const settings = z.looseObject({
  permission: rules.optional(),
  agent: z.record(z.string(), z.looseObject({ permission: rules.optional() })).optional(),
  mcp: z.record(z.string(), z.looseObject({ enabled: z.boolean().optional() })).optional(),
  lsp: z.unknown().optional(),
  formatter: z.unknown().optional()
})
type Settings = z.infer<typeof settings>

const plain = (x: unknown): x is Loose => !!x && typeof x === 'object' && !Array.isArray(x)
/** The way it lays one set of settings over another: names keep their place, and new ones come last. */
function over(under: Loose, top: Loose): Loose {
  const all = { ...under }
  for (const [name, value] of Object.entries(top)) {
    const old = all[name]
    all[name] = plain(old) && plain(value) ? over(old, value) : value
  }
  return all
}
const each = <T>(all: Record<string, T>, make: (x: T) => unknown) =>
  Object.fromEntries(Object.entries(all).map(([name, x]) => [name, make(x)]))
/** One word for everything is short for a rule about everything. */
const spelled = (x: unknown) =>
  plain(x) && typeof x.permission === 'string' ? { ...x, permission: { '*': x.permission } } : x
/** What the person already tells it in this way. It would be gone if ours simply took its place. */
function theirs(): Loose {
  const text = process.env.OPENCODE_CONFIG_CONTENT
  if (!text?.trim()) return {}
  const found: unknown = JSON.parse(text)
  if (!plain(found)) throw Error('Settings')
  return { ...(spelled(found) as Loose), ...(plain(found.agent) && { agent: each(found.agent, spelled) }) }
}
/** Its settings as it would use them, from every file and place they can come from. They may hold keys. */
function settled({ program, root, signal }: Place, env: NodeJS.ProcessEnv) {
  return new Promise<Settings>((resolve, reject) => {
    const child = launchAgent(program, ['debug', 'config', '--pure'], { cwd: root, signal, env })
    let text = ''
    const hurry = setTimeout(() => stopAgent(child), 20_000)
    child.stdin.end()
    child.stderr.resume()
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (part: string) => {
      text += part
      if (text.length > 1 << 23) stopAgent(child)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(hurry)
      if (code !== 0) return reject(Error('Settings'))
      try {
        resolve(settings.parse(JSON.parse(text)))
      } catch {
        reject(Error('Settings'))
      }
    })
  })
}
/**
 * Tells it something that depends on what it was told already, and looks again whether that came out as it was
 * meant. Settings of an organization come after ours, and may have the last word.
 */
async function agreed(
  place: Place,
  env: NodeJS.ProcessEnv,
  say: (now: Settings) => Loose,
  fits: (now: Settings) => boolean,
  why: string
) {
  try {
    const own = theirs()
    let text = JSON.stringify(over(own, say({})))
    for (let i = 0; i < 3; i++) {
      const told = { ...env, OPENCODE_CONFIG_CONTENT: text }
      const now = await settled(place, told)
      const next = JSON.stringify(over(own, say(now)))
      if (next !== text) text = next
      else if (fits(now)) return told
      else break
    }
  } catch {
    place.signal.throwIfAborted()
  }
  throw Error(why)
}

/** As its own rules read a name or a pattern. */
const matches = (text: string, pattern: string) =>
  new RegExp(
    '^' +
      pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.') +
      '$',
    process.platform === 'win32' ? 'si' : 's'
  ).test(text)
/**
 * Of all its rules that match, the last one counts. So ours have to stand last, and a name that was there
 * before keeps its old place. Nobody writes them this way.
 */
const guarded = { bash: 'b?sh', external_directory: 'external?directory' }
function guards(...sets: (Rules | undefined)[]) {
  const all = sets.flatMap((x) => Object.entries(x ?? {}))
  return Object.fromEntries(
    Object.entries(guarded).map(([tool, name]) => {
      type Said = { deny: boolean; byName?: boolean }
      const found = new Map<string, Said>([['*', { deny: false }]])
      for (const [key, value] of all) {
        if (key === name || !matches(tool, key)) continue
        const byName = key === tool
        for (const [pattern, said] of typeof value === 'string' ? [['*', value]] : Object.entries(value)) {
          const deny = said === 'deny'
          // An object puts bare numbers first, where anything after them would count more.
          const at = deny && /^\d+$/.test(pattern) ? pattern + '*' : pattern
          const old = found.get(at)
          // A word about all tools lifts nothing that was forbidden for this one by its name.
          if (!deny && !byName && old?.deny && old.byName) continue
          // Everything stays in front. Forbidding it ends whatever was open before, and nothing else does.
          if (at !== '*') found.delete(at)
          else if (deny) found.clear()
          found.set(at, { deny, byName })
        }
      }
      return [name, Object.fromEntries([...found].map(([at, { deny }]) => [at, deny ? 'deny' : 'ask']))]
    })
  )
}
/** Whether something after our rules would still say otherwise. */
const outdone = (set: Rules = {}) =>
  Object.entries(guarded).some(([tool, name]) => {
    const names = Object.keys(set)
    const at = names.indexOf(name)
    return at >= 0 && names.slice(at + 1).some((x) => !Object.values(guarded).includes(x) && matches(tool, x))
  })
/**
 * OpenCode runs commands and changes files without asking, unless it is told otherwise. Here it changes files of
 * the folder, and asks before every command. What the person forbade stays forbidden.
 */
export const asksFirst = async (place: Place): Promise<Start> => ({
  env: await agreed(
    place,
    { ...process.env },
    ({ permission, agent = {} }) => {
      const touched = Object.entries(agent).filter(([, x]) =>
        Object.keys(x.permission ?? {}).some((key) => Object.keys(guarded).some((tool) => matches(tool, key)))
      )
      return {
        permission: guards(permission),
        ...(touched.length && {
          agent: Object.fromEntries(
            touched.map(([name, x]) => [name, { permission: guards(permission, x.permission) }])
          )
        })
      }
    },
    ({ permission, agent = {} }) =>
      ![permission, ...Object.values(agent).map((x) => x.permission)].some(outdone),
    'Agent settings'
  )
})

/** Everything it could change something with or reach out with. Each is named, besides all that is unknown. */
const closed =
  'bash edit write patch task webfetch websearch codesearch external_directory skill todowrite question'.split(
    ' '
  )
/** The first version this was tried with. */
export const since = [1, 18, 9]
/**
 * It can look at the folder and use the named tools of Shikaki, and nothing else. The rules belong to an agent
 * nobody can know the name of, so no file can loosen them. No other program begins with it either: not from the
 * settings of the folder, and no language server, formatter, plugin or server of the person, because those run
 * what lies in the folder. See docs/SECURITY.md.
 */
export async function onlyReads(place: Place, tools: string[]): Promise<Start> {
  const mode = 'shikaki-' + randomBytes(8).toString('hex')
  const permission = {
    '*': 'deny',
    ...Object.fromEntries(closed.map((x) => [x, 'deny'])),
    read: { '*': 'allow', '*.env': 'deny', '*.env.*': 'deny' },
    glob: 'allow',
    grep: 'allow',
    list: 'allow',
    ...Object.fromEntries(tools.map((x) => ['shikaki_' + x, 'allow']))
  }
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name, value]) =>
        !/^OPENCODE_(PERMISSION$|EXPERIMENTAL)/.test(name) &&
        // Even the person's own word for where settings lie does not count when that is the folder.
        !(/^OPENCODE_CONFIG(_DIR)?$/.test(name) && value && within(place.root, value))
    )
  )
  for (const x of [
    'PURE',
    'DISABLE_PROJECT_CONFIG',
    'DISABLE_EXTERNAL_SKILLS',
    'DISABLE_LSP_DOWNLOAD',
    'DISABLE_AUTOUPDATE'
  ])
    env['OPENCODE_' + x] = '1'
  const told = await agreed(
    place,
    env,
    ({ mcp = {} }) => ({
      lsp: false,
      formatter: false,
      snapshot: false,
      mcp: each(mcp, () => ({ enabled: false })),
      agent: { [mode]: { mode: 'primary', permission } },
      default_agent: mode
    }),
    ({ mcp = {}, lsp, formatter, default_agent }) =>
      !lsp && !formatter && default_agent === mode && Object.values(mcp).every((x) => x.enabled === false),
    'Not held to reading'
  )
  return { mode, since, env: told }
}
function within(root: string, place: string) {
  const way = path.relative(root, path.resolve(root, place))
  return !way.startsWith('..') && !path.isAbsolute(way)
}
