/** The way people look for something: width, capitals and the two Japanese syllabaries make no difference. */
export const folded = (text: string) =>
  text
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (x) => String.fromCharCode(x.charCodeAt(0) - 0x60))
/** Every word has to be somewhere. */
export function finds(query: string, ...texts: (string | undefined)[]) {
  const all = folded(texts.filter(Boolean).join('\n'))
  return folded(query)
    .split(/\s+/)
    .every((x) => all.includes(x))
}
export type Found = { name: string; description: string; tags: string[]; used: number; group: string }

/** What was chosen lately comes first, and is not shown a second time below. */
export function sections<T extends Found>(list: T[], query: string, groups: string[], recent = 5) {
  const hits = list.filter((x) => finds(query, x.name, x.description, ...x.tags))
  if (query.trim()) {
    const words = folded(query.trim())
    const rank = (x: T) => {
      const name = folded(x.name)
      return name === words ? 0 : name.startsWith(words) ? 1 : name.includes(words) ? 2 : 3
    }
    return [{ key: '', items: hits.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)) }]
  }
  const lately = hits
    .filter((x) => x.used)
    .sort((a, b) => b.used - a.used)
    .slice(0, recent)
  return [
    { key: 'recent', items: lately },
    ...groups.map((key) => ({
      key,
      items: hits
        .filter((x) => x.group === key && !lately.includes(x))
        .sort((a, b) => a.name.localeCompare(b.name))
    }))
  ].filter((x) => x.items.length)
}
