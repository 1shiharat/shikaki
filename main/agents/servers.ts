import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { forClaude, serverPlan, shownPlace, type ServerPlan } from '../../core/agents/servers'
import { inputs, type Payload } from '../../shared/ipc'
import type { GivenServers, SeenServer, ServerRow } from '../../shared/servers'
import type { Store } from '../context'
import { trustedRoot } from '../storage/trust'
import { seenServers } from './serverScan'

const key = 'servers'
const most = 60
/** The whole plan is sealed, because a secret can stand in an argument or in an address as well. */
const kept = z
  .array(
    z.object({
      name: z.string(),
      on: z.boolean(),
      plan: z.string(),
      /** Given when something first points at it, and never to another one, even of the same name. */
      id: z.string().uuid().optional(),
      /** What it was when the person let it start to have its tools read. */
      agreed: z.string().optional()
    })
  )
  .default([])
type Kept = z.output<typeof kept>[number]
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
/** What runs or is reached, and which keys it gets. Their values may be renewed without asking again. */
export const printOf = (plan: ServerPlan) =>
  hash(
    plan.kind === 'program'
      ? [plan.command, plan.args, Object.keys(plan.env).sort()]
      : [plan.url, plan.transport, Object.keys(plan.headers).sort()]
  )
/** All of it, also the values. What was shown and what is agreed to are the same only if this is. */
export const wholeOf = (plan: ServerPlan) =>
  hash([printOf(plan), Object.entries(plan.kind === 'program' ? plan.env : plan.headers).sort()])
export type LedgerServer = {
  id: string
  name: string
  plan: ServerPlan
  print: string
  whole: string
  mark: string
  agreed: boolean
}
export const keysOf = (plan: ServerPlan) => Object.keys(plan.kind === 'program' ? plan.env : plan.headers)

/** The servers of tools that the person gives to every agent. The settings of the agents themselves are only read. */
export function serverBook(
  s: Store,
  { seal, unseal }: { seal: (value: string) => string; unseal: (value: string) => string },
  events: (kind: string) => void,
  changed?: () => void
) {
  const all = () => s.load(key, kept)
  function planOf(item: Kept): ServerPlan | undefined {
    try {
      return serverPlan.parse(JSON.parse(unseal(item.plan)))
    } catch {
      // Without its key it stays in the list, so that the person can see and replace it.
      return
    }
  }
  function sealed(plan: ServerPlan) {
    const text = JSON.stringify(plan)
    const value = seal(text)
    if (!value || unseal(value) !== text) throw Error('Key storage unavailable')
    return value
  }
  function save(list: Kept[]) {
    s.set(key, list)
    events('refresh')
    changed?.()
  }
  const views = (): ServerRow[] =>
    all().map((item) => {
      const plan = planOf(item)
      return {
        name: item.name,
        on: item.on && !!plan,
        kind: plan?.kind ?? 'program',
        place: plan ? shownPlace(plan) : '',
        keys: plan ? keysOf(plan) : [],
        sse: plan?.kind === 'url' && plan.transport === 'sse'
      }
    })
  function add(servers: { name: string; plan: ServerPlan }[]) {
    const list = all()
    const names = new Set(list.map((x) => x.name))
    for (const { name, plan } of servers) {
      if (names.has(name)) throw Error('Server exists')
      names.add(name)
      list.push({ name, on: true, plan: sealed(plan) })
    }
    if (list.length > most) throw Error('Too many servers')
    save(list)
    return views()
  }
  function ledger(): LedgerServer[] {
    const list = all()
    if (list.some((x) => !x.id)) {
      for (const item of list) item.id ??= randomUUID()
      s.set(key, list)
    }
    return list.flatMap((item) => {
      const plan = planOf(item)
      if (!plan) return []
      const print = printOf(plan)
      const { id, name, agreed } = item
      const mark = hash(item.plan)
      return [{ id: id!, name, plan, print, whole: wholeOf(plan), mark, agreed: agreed === print }]
    })
  }
  const pick = (id: string) => ledger().find((x) => x.id === id)
  /** The person saw all of it and let it start. Another command or address has to be agreed to anew. */
  function agree(id: string, whole: string) {
    const list = all()
    const item = list.find((x) => x.id === id)
    const found = pick(id)
    if (!item || !found || found.whole !== whole) throw Error('File changed')
    item.agreed = found.print
    save(list)
  }
  /** Adds one only to read from. No conversation gets it until the person switches it on. */
  function bring(name: string, plan: ServerPlan) {
    const list = all()
    const names = new Set(list.map((x) => x.name))
    let free = name
    for (let n = 2; names.has(free); n++) free = name.slice(0, 60) + '-' + n
    if (list.length >= most) throw Error('Too many servers')
    const id = randomUUID()
    save([...list, { id, name: free, on: false, plan: sealed(plan) }])
    return id
  }
  /** A key goes straight from its own field into the vault. */
  function setKey(id: string, name: string, value: string) {
    const list = all()
    const item = list.find((x) => x.id === id)
    const plan = item && planOf(item)
    if (!plan) throw Error('Server')
    const before = printOf(plan)
    const next = serverPlan.parse(
      plan.kind === 'program'
        ? { ...plan, env: { ...plan.env, [name]: value } }
        : { ...plan, headers: { ...plan.headers, [name]: value } }
    )
    // The person just gave it this key, so what they agreed to stays agreed.
    if (item.agreed === before) item.agreed = printOf(next)
    item.plan = sealed(next)
    save(list)
    return { before, after: printOf(next) }
  }
  function find(name: string) {
    const list = all()
    const item = list.find((x) => x.name === name)
    if (!item) throw Error('Server')
    return { list, item }
  }
  const scan = (sid?: number) => seenServers(sid ? trustedRoot(s, s.thread(sid).root) : undefined)
  const actions = {
    servers: [inputs.servers, views] as const,
    addServers: [inputs.addServers, (p: Payload<'addServers'>) => add(p.servers)] as const,
    /** Everything of one server except the values of its keys. */
    serverPlan: [
      inputs.serverPlan,
      (p: Payload<'serverPlan'>) => {
        const plan = planOf(find(p.name).item)
        if (!plan) return null
        const empty = Object.fromEntries(keysOf(plan).map((x) => [x, '']))
        return plan.kind === 'program' ? { ...plan, env: empty } : { ...plan, headers: empty }
      }
    ] as const,
    editServer: [
      inputs.editServer,
      (p: Payload<'editServer'>) => {
        const { list, item } = find(p.name)
        if (p.to !== p.name && list.some((x) => x.name === p.to)) throw Error('Server exists')
        const old = planOf(item)
        // A value goes along only to where it went before.
        const same =
          !!old &&
          (old.kind === 'url'
            ? p.plan.kind === 'url' && new URL(old.url).origin === new URL(p.plan.url).origin
            : p.plan.kind === 'program' && old.command === p.plan.command)
        const before: Record<string, string> = !same ? {} : old.kind === 'program' ? old.env : old.headers
        const filled = (map: Record<string, string>) =>
          Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v || before[k] || '']))
        const plan =
          p.plan.kind === 'program'
            ? { ...p.plan, env: filled(p.plan.env) }
            : { ...p.plan, headers: filled(p.plan.headers) }
        item.name = p.to
        item.plan = sealed(plan)
        save(list)
        return views()
      }
    ] as const,
    switchServer: [
      inputs.switchServer,
      (p: Payload<'switchServer'>) => {
        const { list, item } = find(p.name)
        item.on = p.on
        save(list)
        return views()
      }
    ] as const,
    dropServer: [
      inputs.dropServer,
      (p: Payload<'dropServer'>) => {
        save(find(p.name).list.filter((x) => x.name !== p.name))
        return views()
      }
    ] as const,
    seenServers: [
      inputs.seenServers,
      async (p: Payload<'seenServers'>) => {
        const names = new Set(all().map((x) => x.name))
        const { seen, failed } = await scan(p.sid)
        return {
          seen: seen.map(({ name, from, file, plan }): SeenServer => ({
            name,
            from,
            file,
            place: shownPlace(plan),
            keys: keysOf(plan),
            known: names.has(name)
          })),
          failed: failed.map((x) => x.file)
        }
      }
    ] as const,
    takeServers: [
      inputs.takeServers,
      async (p: Payload<'takeServers'>) => {
        const { seen } = await scan(p.sid)
        const wanted = p.servers.map(({ name, file }) => {
          const found = seen.find((x) => x.name === name && x.file === file)
          if (!found) throw Error('File changed')
          return { name, plan: found.plan }
        })
        return add(wanted)
      }
    ] as const
  }
  /** What an agent gets with its next request. */
  function given(): GivenServers | undefined {
    const list = all().flatMap((x) => {
      const plan = x.on && planOf(x)
      return plan ? [{ name: x.name, plan }] : []
    })
    if (!list.length) return
    const version = createHash('sha256')
      .update(JSON.stringify(list.map((x) => [x.name, forClaude(x.name, x.plan)])))
      .digest('hex')
      .slice(0, 12)
    return { version, list }
  }
  return { actions, given, ledger, pick, agree, bring, setKey, scan }
}
