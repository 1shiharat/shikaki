import { isSearch, local, openable, siteName } from './address'

/** An address the person has been to or has kept. */
export type Place = {
  url: string
  title: string
  /** How often they went there, and how often because they typed or chose it in the address bar. */
  visits: number
  typed: number
  last: number
  /** The name of the bookmark, when it is one. */
  kept?: string
}
export type Hit = {
  kind: 'open' | 'kept' | 'been' | 'server' | 'words'
  url: string
  title: string
  /** The tab it already stands in. */
  page?: number
}
/** What stands in the field after one more letter, with the added part selected. */
export type Suggestions = { hits: Hit[]; complete?: { text: string; url: string } }

const day = 86400000
/** Written small, without accents and with full-width letters made narrow, as people type it. */
export const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/(?<=[a-z])\p{M}+/giu, '')
    .normalize('NFC')
    .toLowerCase()

/** Often and lately. A place that was typed counts more than one that was only passed. */
export const weightOfPlace = ({ visits, typed, last, kept }: Place, now: number) => {
  const age = Math.max(0, now - last) / day
  const fresh = age < 4 ? 1 : age < 14 ? 0.7 : age < 31 ? 0.5 : age < 90 ? 0.3 : 0.1
  return (Math.min(visits, 40) + 5 * Math.min(typed, 20)) * fresh + (kept === undefined ? 0 : 8)
}
/** The address without what nobody types. */
export const bare = (url: string) => url.replace(/^https?:\/\/(?:www\.)?/, '')
function readable(url: string) {
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}
/** How well a place fits the words, or 0 when one of them is nowhere in it. */
export function fits(words: string[], place: Pick<Place, 'url' | 'title' | 'kept'>) {
  const address = plain(readable(bare(place.url)))
  const site = address.split(/[/?#]/)[0]
  const names = plain(place.title + '\n' + (place.kept ?? ''))
  let sum = 0
  for (const word of words) {
    const inSite = site.indexOf(word)
    const part =
      inSite === 0
        ? 12
        : inSite > 0 && /[.-]/.test(site[inSite - 1])
          ? 8
          : begins(names, word)
            ? 7
            : names.includes(word)
              ? 4
              : inSite > 0
                ? 3
                : address.includes(word)
                  ? 2
                  : 0
    if (!part) return 0
    sum += part
  }
  return sum / words.length
}
const begins = (text: string, word: string) => {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1))
    if (!at || /[\s\p{P}\p{S}]/u.test(text[at - 1])) return true
  return false
}

export function suggest(
  typed: string,
  from: {
    places: Place[]
    open?: { url: string; title: string; page?: number }[]
    servers?: number[]
    words?: string[]
  },
  options: { now: number; most?: number; complete?: boolean }
): Suggestions {
  const { now, most = 8 } = options
  const asked = plain(typed.trim())
  const words = bare(asked).split(/\s+/).filter(Boolean)
  const ranked = from.places
    .map((place) => {
      const fit = words.length ? fits(words, place) : 1
      return { place, fit, score: fit && fit * 4 + Math.min(60, weightOfPlace(place, now)) }
    })
    .filter((x) => x.fit)
    .sort((a, b) => b.score - a.score || b.place.last - a.place.last)
  const hits: Hit[] = []
  const seen = new Set<string>()
  const add = (hit: Hit) => {
    // One line for a page, however its address is written.
    const key = bare(hit.url).replace(/\/(?:#.*)?$/, '')
    if (seen.has(key) || hits.length >= most) return
    seen.add(key)
    hits.push(hit)
  }
  if (words.length)
    for (const x of (from.open ?? []).filter((x) => fits(words, x)).slice(0, 2)) add({ kind: 'open', ...x })
  for (const port of from.servers ?? []) {
    const url = `http://localhost:${port}/`
    if (!words.length || fits(words, { url, title: '' })) add({ kind: 'server', url, title: '' })
  }
  const complete = options.complete === false ? undefined : completed(typed, ranked, now)
  // What the field completes to is what Enter opens, so it comes first.
  if (complete) {
    const { url } = complete
    const known = from.places.find((x) => bare(x.url) === bare(url))
    if (!hits.some((x) => bare(x.url) === bare(url))) {
      seen.add(bare(url).replace(/\/$/, ''))
      hits.unshift({
        kind: known?.kept === undefined ? 'been' : 'kept',
        url,
        title: known?.kept || known?.title || ''
      })
    }
  }
  const room = Math.min(3, from.words?.length ?? 0)
  for (const { place } of ranked) {
    if (hits.length >= most - room) break
    add({
      kind: place.kept === undefined ? 'been' : 'kept',
      url: place.url,
      title: place.kept || place.title
    })
  }
  for (const text of (from.words ?? []).slice(0, most - hits.length))
    if (plain(text) !== asked) hits.push({ kind: 'words', url: '', title: text })
  return { hits, ...(complete && { complete }) }
}

/** Finishes an address the person has typed or kept before: first the site, and its pages only after a slash. */
function completed(typed: string, ranked: { place: Place }[], now: number) {
  const start = typed.replace(/^\s+/, '')
  if (!start || /\s/.test(start)) return
  const scheme = /^https?:\/\/(?:www\.)?/i.exec(start)?.[0] ?? (/^www\./i.exec(start)?.[0] || '')
  const rest = start.slice(scheme.length).toLowerCase()
  if (!rest) return
  const deep = rest.includes('/')
  // A whole address goes where it says: the front of a site, or a page that was opened before.
  if (/^[^/]+\/$/.test(rest) || (deep && ranked.some((x) => bare(x.place.url).toLowerCase() === rest))) return
  for (const { place } of ranked) {
    if (place.kept === undefined && !place.typed && weightOfPlace(place, now) < 3) continue
    const address = bare(place.url)
    const { origin } = new URL(place.url)
    const [text, url] = deep ? [address, place.url] : [address.split(/[/?#]/)[0] + '/', origin + '/']
    if (!text.toLowerCase().startsWith(rest) || text.length === rest.length) continue
    return { text: start + text.slice(rest.length), url }
  }
}

/** One use of these opens something for somebody, so they are neither kept nor offered again. */
const secret =
  /^(?:code|state|token|.*[_-]?token|id_token|ticket|otp|sig|signature|password|passwd|pwd|secret|api_?key|session(?:_?id)?|sid|nonce|x-amz-.*|samlresponse|samlrequest)$/i
/** The address as it may be remembered, or '' when it should not be. */
export function memorable(url: string) {
  if (!openable(url) || url.length > 2000) return ''
  const at = new URL(url)
  for (const name of [...at.searchParams.keys()]) if (secret.test(name)) return ''
  if (/(?:^#|&)(?:access_token|id_token|code|token)=/i.test(at.hash)) return ''
  return at.href
}
/** Whether what is typed may be sent to the search service for ideas: words, and nothing that looks private. */
export function askable(typed: string) {
  const text = typed.trim()
  if (text.length < 2 || text.length > 60) return false
  if (/^[\w-]+:|[\\/@]/.test(text) || !isSearch(text)) return false
  // Numbers of cards, telephones and customers.
  if (/\d{9}/.test(text.replace(/[\s-]/g, ''))) return false
  // Long mixtures of letters and digits are keys and passwords rather than words.
  return !text.split(/\s+/).some((x) => x.length > 11 && /\d/.test(x) && /[a-z]/i.test(x))
}
/** Sites people come back to, for a new tab. Each site once. */
export function favourites(places: Place[], now: number, most = 8) {
  const best = new Map<string, Place>()
  for (const place of [...places].sort((a, b) => weightOfPlace(b, now) - weightOfPlace(a, now))) {
    const site = siteName(place.url)
    if (site && !local(place.url) && !best.has(site)) best.set(site, place)
    if (best.size >= most) break
  }
  return [...best.values()]
}
