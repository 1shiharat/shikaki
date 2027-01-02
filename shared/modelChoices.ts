import type { Snapshot } from './model'
const claude = ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-fable-5-2']
const gemini = ['gemini-4-neon', 'gemini-4-carbon', 'gemini-helium', 'gemini-3.5-flash-lite']
const gpt = ['gpt-6.1-sol', 'gpt-6-luna']
export const defaults: Record<string, string[]> = {
  Anthropic: claude,
  claude,
  gemini,
  Google: gemini,
  'Vertex AI': gemini,
  OpenAI: gpt,
  codex: ['gpt-6.3-astra', 'gpt-6.2-sol', ...gpt]
}
export function displayModel(p: string, m: string) {
  if (!defaults[p] || !/^(claude|gpt|gemini)-[\w.-]+$/.test(m)) return m
  return m
    .replace(
      /^claude-(\w)(\w+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/,
      (_, a, b, c, d) => 'Claude ' + a.toUpperCase() + b + ' ' + c + (d ? '.' + d : '')
    )
    .split('-')
    .map((x) => (x === 'gpt' ? 'GPT' : x.charAt(0).toUpperCase() + x.slice(1)))
    .join(' ')
}

/** What a model is called: by its agent, or else by its id. */
export const modelTitle = (s: Pick<Snapshot, 'modelNames'>, p: string, m: string) =>
  s.modelNames?.[p]?.[m] ?? displayModel(p, m)

export function pickerModels(s: Pick<Snapshot, 'models' | 'recentModels' | 'modelPicks'>, provider: string) {
  const selected = s.modelPicks?.[provider]
  if (selected) return selected
  const reported = s.models[provider] || []
  return [
    ...new Set([
      ...(s.recentModels[provider] || []),
      ...(reported.length ? reported : defaults[provider] || [])
    ])
  ]
}
export const validModel = (id: string) =>
  id.length > 0 && id.length <= 200 && !/[,\p{Cc}]/u.test(id) && !id.startsWith('-')
