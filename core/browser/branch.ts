import { openable } from './address'

/** A bookmark, or a folder with what is in it. */
export type Branch = { title: string; url?: string; inside?: Branch[] }

const names: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const unescape = (text: string) =>
  text.replace(
    /&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi,
    (all: string, ten?: string, hex?: string, name?: string) => {
      const code = ten ? Number(ten) : hex ? parseInt(hex, 16) : 0
      if (name) return Object.hasOwn(names, name.toLowerCase()) ? names[name.toLowerCase()] : all
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ''
    }
  )
const escape = (text: string) =>
  text.replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]!)
const cleaned = (text: string) =>
  unescape(text.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim()

/** The file every browser writes. It is no proper HTML, so only its own few marks are looked for. */
export function readBookmarks(html: string): Branch[] {
  const top: Branch[] = []
  const open: Branch[][] = [top]
  let next: Branch[] | undefined
  const marks = /<h3\b[^>]*>([\s\S]*?)<\/h3>|<a\b([^>]*)>([\s\S]*?)<\/a>|<(\/?)dl\b[^>]*>/gi
  for (const [, folder, link, name, end] of html.matchAll(marks)) {
    const here = open.at(-1)!
    if (folder !== undefined) {
      const inside: Branch[] = []
      here.push({ title: cleaned(folder), inside })
      next = inside
    } else if (link !== undefined) {
      const found = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(link)
      const url = unescape(found?.[1] ?? found?.[2] ?? found?.[3] ?? '').trim()
      if (openable(url)) here.push({ title: cleaned(name ?? ''), url })
    } else if (end) {
      if (open.length > 1) open.pop()
      next = undefined
    } else if (next && open.length < 40) {
      open.push(next)
      next = undefined
      // The outermost list belongs to no folder.
    } else if (open.length < 40) open.push(here)
  }
  return top
}
export function writeBookmarks(tree: Branch[], title: string) {
  const lines = (list: Branch[], depth: number): string[] =>
    list.flatMap(({ title, url, inside }) => {
      const pad = '    '.repeat(depth)
      if (url) return [`${pad}<DT><A HREF="${escape(url)}">${escape(title)}</A>`]
      return [
        `${pad}<DT><H3>${escape(title)}</H3>`,
        pad + '<DL><p>',
        ...lines(inside ?? [], depth + 1),
        pad + '</DL><p>'
      ]
    })
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    `<TITLE>${escape(title)}</TITLE>`,
    `<H1>${escape(title)}</H1>`,
    '<DL><p>',
    ...lines(tree, 1),
    '</DL><p>',
    ''
  ].join('\n')
}
/** The bookmarks of Chrome and its relatives. The bar comes first, as people see it there. */
export function readChromium(data: unknown): Branch[] {
  const roots = (data as { roots?: Record<string, unknown> } | null)?.roots
  if (!roots || typeof roots !== 'object') return []
  const walk = (list: unknown, depth: number): Branch[] =>
    !Array.isArray(list) || depth > 40
      ? []
      : list.flatMap((x: { type?: unknown; name?: unknown; url?: unknown; children?: unknown }): Branch[] => {
          const title = typeof x?.name === 'string' ? x.name.trim() : ''
          if (x?.type === 'url' && typeof x.url === 'string')
            return openable(x.url) ? [{ title, url: x.url }] : []
          return x?.type === 'folder' ? [{ title, inside: walk(x.children, depth + 1) }] : []
        })
  const of = (name: string) => walk((roots[name] as { children?: unknown } | undefined)?.children, 0)
  return [...of('bookmark_bar'), ...of('other'), ...of('synced')]
}
export const countBranches = (tree: Branch[]): number =>
  tree.reduce((n, x) => n + (x.url ? 1 : countBranches(x.inside ?? [])), 0)
