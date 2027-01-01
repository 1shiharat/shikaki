const names: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  copy: '©',
  reg: '®',
  yen: '¥',
  euro: '€',
  times: '×',
  middot: '·',
  bull: '•',
  laquo: '«',
  raquo: '»'
}
/** Characters written by number or name, in HTML and in XML. */
export const unescape = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (whole, dec, hex, name) => {
    if (name) return names[name.toLowerCase()] ?? whole
    const code = dec ? Number(dec) : parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
export const htmlTitle = (html: string) =>
  unescape(/<title[^>]*>([\s\S]{0,500}?)<\/title>/i.exec(html)?.[1] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
/** The words of a page in the order in which they are read. */
export function htmlText(html: string) {
  // The main part is what the page is about. Menus and footers repeat on every page.
  const main = /<(main|article)\b[^>]*>([\s\S]*)<\/\1>/i.exec(html)?.[2]
  const body = main && main.length > 500 ? main : html
  const kept: string[] = []
  const text = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|svg|head|nav|footer|iframe)\b[\s\S]*?<\/\1\s*>/gi, '')
    // Code keeps its lines.
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (_, x: string) => {
      kept.push(unescape(x.replace(/<[^>]*>/g, '')))
      return `\n\0${kept.length - 1}\0\n`
    })
    .replace(/\s+/g, ' ')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n: string) => '\n\n' + '#'.repeat(Number(n)) + ' ')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/t[dh]\s*>/gi, '\t')
    .replace(/<br\b[^>]*>|<\/(?:tr|dt|dd)\s*>/gi, '\n')
    .replace(/<\/?(?:p|div|section|article|header|table|ul|ol|dl|blockquote|h[1-6]|figure)\b[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
  return unescape(text)
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\0(\d+)\0/g, (_, i: string) => kept[Number(i)])
    .trim()
}

const most = 5 * 1024 * 1024
/** A name or number that means this computer or the network around it. */
const near = (host: string) =>
  /^(?:localhost|.*\.(?:local|localhost|internal|home\.arpa)|\[.*\]|\d+(?:\.\d+){3}|\d+|[^.]+)$/i.test(host)
/** Loads one public page. It goes through no login and sends nothing about the person. */
export async function fetchPage(address: string, load: typeof fetch = fetch) {
  const signal = AbortSignal.timeout(20000)
  let url = new URL(address)
  for (let hop = 0; hop < 6; hop++) {
    if (url.protocol !== 'https:' || url.username || url.password || near(url.hostname)) throw Error('HTTPS')
    const res = await load(url, {
      redirect: 'manual',
      signal,
      headers: { Accept: 'text/html,text/plain,application/pdf,*/*;q=0.5' }
    })
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel()
      url = new URL(res.headers.get('location') ?? '', url)
      continue
    }
    if (!res.ok || !res.body) throw Error('HTTP ' + res.status)
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of res.body) {
      if ((size += chunk.length) > most) throw Error('Too large')
      chunks.push(chunk)
    }
    return {
      url: url.href,
      name: decodeURIComponent(url.pathname.split('/').findLast(Boolean) ?? '') || url.hostname,
      type: res.headers.get('content-type') ?? '',
      data: Buffer.concat(chunks)
    }
  }
  throw Error('Redirect')
}
