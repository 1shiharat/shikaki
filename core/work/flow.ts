/** Work that an agent hands to many others at once, in phases. */
export type FlowAgent = {
  index: number
  label: string
  /** The index of its phase. */
  phase: number
  state: 'waiting' | 'running' | 'done' | 'failed' | 'stopped'
  /** Names its record. */
  id?: string
  model?: string
  started?: number
  ended?: number
  tokens?: number
  uses?: number
  /** The latest thing it did. */
  doing?: string
  prompt?: string
  result?: string
}
export type Flow = {
  name: string
  phases: { index: number; title: string }[]
  agents: FlowAgent[]
  /** What the run is called, so that it can be picked up again. */
  run?: string
  script?: string
}
/** A note about a run. It may only say what changed. */
export type FlowChange = Partial<Omit<Flow, 'agents'>> & {
  agents?: (Partial<FlowAgent> & { index: number })[]
  /** Where the records of its agents lie. */
  place?: string
}
export type FlowBrief = {
  name: string
  phase: string
  done: number
  failed: number
  total: number
  /** Whether it can be picked up where it stopped. */
  run?: string
}
export type FlowRecord = Flow & { place?: string }

/** Adds a note to what is known. Phases and agents that the note leaves out stay as they were. */
export function mergeFlow(old: FlowRecord | undefined, change: FlowChange): FlowRecord {
  const { phases, agents, ...rest } = change
  const known = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined))
  const flow: FlowRecord = {
    ...(old ?? { name: '' }),
    ...known,
    phases: old?.phases ?? [],
    agents: old?.agents ?? []
  }
  if (phases?.length) {
    const all = new Map(flow.phases.map((x) => [x.index, x]))
    for (const x of phases) all.set(x.index, x)
    flow.phases = [...all.values()].sort((a, b) => a.index - b.index)
  }
  if (agents?.length) {
    const all = new Map(flow.agents.map((x) => [x.index, x]))
    for (const x of agents) {
      const before = all.get(x.index)
      // The count of steps alone does not make an agent.
      if (!before && !x.label) continue
      const next = Object.fromEntries(Object.entries(x).filter(([, value]) => value !== undefined))
      all.set(x.index, { label: '', phase: 0, state: 'waiting', ...before, ...next, index: x.index })
    }
    flow.agents = [...all.values()].sort((a, b) => a.index - b.index)
  }
  return flow
}
/** What was open when the run ended will not go on. */
export function endFlow(flow: FlowRecord): FlowRecord {
  return {
    ...flow,
    agents: flow.agents.map((x) =>
      x.state === 'running' || x.state === 'waiting' ? { ...x, state: 'stopped' } : x
    )
  }
}
export function briefFlow({ name, phases, agents, run }: Flow): FlowBrief {
  const now = agents.findLast((x) => x.state === 'running') ?? agents.at(-1)
  return {
    name,
    phase: phases.find((x) => x.index === now?.phase)?.title ?? '',
    done: agents.filter((x) => x.state === 'done').length,
    failed: agents.filter((x) => x.state === 'failed').length,
    total: agents.length,
    run
  }
}

const literal = (source: string, key: string) =>
  [
    ...source.matchAll(
      new RegExp(
        `\\b${key}\\s*:\\s*(?:'((?:\\\\.|[^'\\\\])*)'|"((?:\\\\.|[^"\\\\])*)"|\`((?:\\\\.|[^\`\\\\])*)\`)`,
        'g'
      )
    )
  ].map((x) => (x[1] ?? x[2] ?? x[3]).replace(/\\(.)/g, (_, c: string) => (c === 'n' ? ' ' : c)))
/** What a script says about itself, before anything of it runs. */
export function flowPlan(script: string) {
  const from = script.search(/\bmeta\s*=\s*\{/)
  if (from < 0) return
  let depth = 0
  let quote = ''
  let end = from
  for (; end < script.length; end++) {
    const c = script[end]
    if (quote) {
      if (c === '\\') end++
      else if (c === quote) quote = ''
    } else if (`'"\``.includes(c)) quote = c
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) break
  }
  const meta = script.slice(from, end + 1)
  // The phases carry titles of their own, so the rest is read without them.
  const at = meta.search(/\bphases\s*:/)
  const phases = at < 0 ? '' : meta.slice(at)
  const head = at < 0 ? meta : meta.slice(0, at)
  return {
    name: literal(head, 'name')[0] ?? literal(meta, 'name')[0] ?? '',
    about: literal(head, 'description')[0] ?? literal(meta, 'description')[0] ?? '',
    phases: literal(phases, 'title')
  }
}
