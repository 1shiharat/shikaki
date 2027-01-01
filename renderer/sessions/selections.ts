type Option = { value: string; label: string; description?: string }
type Field = {
  id: string
  title: string
  description: string
  options: Option[]
  required: boolean
  multiSelect: boolean
  allowOther: boolean
  numeric: boolean
  type: string
  schema: Record<string, unknown>
}
export type Selection = { values: string[]; other: string }
const record = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}
const text = (v: unknown) => (typeof v === 'string' ? v : '')
export function fieldsOf(value: unknown): Field[] {
  const request = record(value)
  if (request.mode === 'url') return []
  const schema = record(request.requestedSchema)
  const fields: Field[] = []
  const items = request.items ?? request.questions
  const entries: [string, unknown][] = Array.isArray(items)
    ? items.map((x, i) => [text(record(x).id) || String(i), x])
    : request.requestedSchema === undefined
      ? [['answer', { type: 'string' }]]
      : Object.entries(record(schema.properties))
  if (entries.length > 64 || new Set(entries.map(([id]) => id)).size !== entries.length) return []
  for (const [id, x] of entries) {
    const f = record(x),
      multiSelect = f.type === 'array' || f.multiSelect === true
    const choices = f.type === 'array' ? record(f.items) : f
    const type = text(f.type) || 'string'
    const numeric = type === 'integer' || type === 'number'
    if (!numeric && !['boolean', 'string', 'array'].includes(type)) return []
    const opts =
      type === 'boolean'
        ? ['true', 'false']
        : (choices.enum ?? choices.oneOf ?? choices.anyOf ?? choices.options ?? [])
    if (!Array.isArray(opts) || opts.length > 200) return []
    const options = opts.map((o, i) => {
      const info = record(o)
      const value = text(o) || text(info.value) || text(info.const) || text(info.label)
      const name = Array.isArray(choices.enumNames) ? text(choices.enumNames[i]) : ''
      return {
        value,
        label: text(info.title) || text(info.label) || name || value,
        description: text(info.description)
      }
    })
    if (options.some((o) => !o.value) || (multiSelect && !options.length)) return []
    fields.push({
      id,
      title: text(f.question) || text(f.title) || id,
      description: text(f.description),
      options,
      required:
        Array.isArray(items) ||
        !request.requestedSchema ||
        (Array.isArray(schema.required) && schema.required.includes(id)),
      multiSelect,
      allowOther: !options.length || (Array.isArray(items) && f.allowFreeText === true),
      numeric,
      type,
      schema: f
    })
  }
  return fields
}
// Keep a single choice and free text mutually exclusive. Multiple choices retain the custom answer.
export function toggleOption(field: Field, current: Selection, value: string): Selection {
  if (!field.options.some((option) => option.value === value)) return current
  return field.multiSelect
    ? {
        values: current.values.includes(value)
          ? current.values.filter((item) => item !== value)
          : [...current.values, value],
        other: current.other
      }
    : { values: [value], other: '' }
}
export function setOther(field: Field, current: Selection, other: string): Selection {
  if (!field.allowOther) return current
  return { values: !field.multiSelect && other.trim() ? [] : current.values, other }
}
export function buildAnswer(fields: Field[], selections: Record<string, Selection>) {
  if (!fields.length) return null
  const answers: [string, unknown][] = []
  for (const field of fields) {
    const { id, options, schema } = field
    const current = Object.hasOwn(selections, id) ? selections[id] : { values: [], other: '' }
    const chosen = options
      .filter((option) => current.values.includes(option.value))
      .map((option) => option.value)
    const other = field.allowOther ? current.other.trim() : ''
    if (other && !chosen.includes(other)) chosen.push(other)
    if (!chosen.length) {
      if (field.required) return null
      continue
    }
    const raw = chosen[0]
    const value = field.multiSelect
      ? chosen
      : field.numeric
        ? Number(raw)
        : field.type === 'boolean'
          ? raw === 'true'
          : raw
    if (
      typeof value === 'number' &&
      (!Number.isFinite(value) ||
        (field.type === 'integer' && !Number.isSafeInteger(value)) ||
        value < Number(schema.minimum) ||
        value > Number(schema.maximum))
    )
      return null
    if (
      typeof value === 'string' &&
      (Array.from(value).length < Number(schema.minLength) ||
        Array.from(value).length > Number(schema.maxLength))
    )
      return null
    if (
      Array.isArray(value) &&
      (value.length < Number(schema.minItems) || value.length > Number(schema.maxItems))
    )
      return null
    answers.push([id, value])
  }
  const json = JSON.stringify(Object.fromEntries(answers))
  return json.length <= 4000 ? json : null
}
