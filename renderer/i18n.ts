import { apis } from '../shared/apis'
import { providerTitle } from '../shared/catalog'
import { preferencesStore as storage } from './shell/preferences'
import data from './words.txt'
export const langs = {
  ja: '日本語',
  en: 'English',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  ko: '한국어',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  'pt-BR': 'Português'
}
export let locale: string
const words = new Map(
  data
    .trim()
    .split('\n')
    .map((line) => {
      const a = line.split('|')
      return [a[0], a]
    })
)
export function language(value: string = 'ja') {
  locale = Object.hasOwn(langs, value) ? value : 'ja'
  document.documentElement.lang = locale
  storage.setItem('lang', locale)
  return locale
}
language(
  storage.getItem('lang') ||
    Object.keys(langs).find((l) => navigator.language === l || navigator.language.split('-')[0] === l)
)
export const tr = (k: string) => words.get(k)?.[Object.keys(langs).indexOf(locale) + 1] ?? k
/**
 * A sentence with a number in it. Words that change with it stand as [one~many], and every language has its own
 * rule for when it is one.
 */
export const counted = (k: string, n: number) =>
  tr(k)
    .replace(/\[([^[\]~]*)~([^[\]~]*)\]/g, (_, one: string, many: string) =>
      new Intl.PluralRules(locale).select(n) === 'one' ? one : many
    )
    .replaceAll('{n}', n.toLocaleString(locale))
export const fmt = (d: number) =>
  new Date(d).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
/** A size the way people say it, such as 3.4 MB. */
export function bytes(size: number) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const
  const step = Math.min(units.length - 1, Math.floor(Math.log10(Math.max(1, size)) / 3))
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: units[step],
    maximumFractionDigits: step > 1 ? 1 : 0
  }).format(size / 1000 ** step)
}

export function statusLabel(value: string) {
  const key: Record<string, string> = {
    open: 'opened',
    merged: 'merged',
    closed: 'closed',
    scheduled: 'scheduled',
    ready: 'ready',
    success: 'passed',
    completed: 'done',
    failure: 'failed',
    cancelled: 'interrupted',
    pending: 'waiting',
    in_progress: 'running',
    timed_out: 'failed',
    action_required: 'waiting'
  }
  const normalized = String(value).toLowerCase()
  return tr(Object.hasOwn(key, normalized) ? key[normalized] : words.has(normalized) ? normalized : 'unknown')
}

/** Name of an AI connection as people know it. */
export const providerName = (id: string) =>
  id === 'local'
    ? tr(id)
    : id === 'offline'
      ? tr('offlineModel')
      : Object.hasOwn(apis, id)
        ? id
        : providerTitle(id)
