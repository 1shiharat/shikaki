import type { Offer } from '../../shared/model'

const steps = ['none', 'low', 'medium', 'high', 'xhigh', 'max']
/** Reads what a program prints about its models: an id in every line, and its name after a tab. */
export function readModels(provider: string, text: string): Offer {
  const found = text
    .split('\n')
    .map((line) => line.trim().split('\t'))
    .filter(([id]) => /^[\w./:@-]{1,180}$/.test(id))
    .slice(0, 300)
  const names: Record<string, string> = {}
  if (provider !== 'antigravity') {
    for (const [id, name] of found) if (name?.trim()) names[id] = name.trim().slice(0, 120)
    return { models: [...new Set(found.map(([id]) => id))], names }
  }
  // It lists a model once for every effort. In a conversation the two are chosen apart.
  const efforts: Record<string, string[]> = {}
  for (const [id, name] of found) {
    const [, base, step] = id.match(/^(.+)-([a-z]+)$/) ?? []
    const known = steps.includes(step)
    const model = known ? base : id
    efforts[model] = [...(efforts[model] ?? []), ...(known ? [step] : [])]
    const title = known ? name?.replace(/\s*\([^()]*\)\s*$/, '') : name
    if (title?.trim()) names[model] = title.trim().slice(0, 120)
  }
  const order = (list: string[]) => steps.filter((x) => list.includes(x))
  const models = Object.keys(efforts)
  for (const model of models) efforts[model] = order(efforts[model])
  return {
    models,
    names,
    ...(models.length && { efforts: { ...efforts, '': order(Object.values(efforts).flat()) } })
  }
}
