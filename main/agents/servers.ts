import { createHash } from 'node:crypto'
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
const kept = z.array(z.object({ name: z.string(), on: z.boolean(), plan: z.string() })).default([])
type Kept = z.output<typeof kept>[number]
const keysOf = (plan: ServerPlan) => Object.keys(plan.kind === 'program' ? plan.env : plan.headers)

/** The servers of tools that the person gives to every agent. The settings of the agents themselves are only read. */
export function serverBook(
  s: Store,
  { seal, unseal }: { seal: (value: string) => string; unseal: (value: string) => string },
  events: (kind: string) => void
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
  return { actions, given }
}
