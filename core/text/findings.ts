/** One thing a review found. Levels count from the most urgent. */
export type Finding = { level?: number; title: string; file: string; line?: number; body: string }

const head = /^[-*] (?:\[P(\d)\] )?(.+?) (?:—|--|–) (\S.*?):(\d+)(?:-\d+)?$/
/** Reads the list that Codex writes at the end of a review, and the words before it. */
export function reviewFindings(text: string) {
  if (!/^[-*] \[P\d\] /m.test(text)) return
  const lines = text.split('\n')
  const list: Finding[] = []
  const words: string[] = []
  for (const line of lines) {
    const found = head.exec(line)
    const last = list.at(-1)
    if (found)
      list.push({
        level: found[1] ? Number(found[1]) : undefined,
        title: found[2],
        file: found[3],
        line: Number(found[4]),
        body: ''
      })
    else if (last && (/^\s{2}/.test(line) || !line.trim())) last.body += line.replace(/^ {2}/, '') + '\n'
    // Something else that follows the list would be lost otherwise.
    else if (last) return
    else words.push(line)
  }
  if (!list.length) return
  return {
    words: words
      .join('\n')
      .replace(/\n*(?:Full )?[Rr]eview comments?:\s*$/, '')
      .trim(),
    list: list.map((x) => ({ ...x, body: x.body.trim() }))
  }
}
const urgent: Record<string, number> = { important: 1, pre_existing: 2, nit: 3 }
/** The same from the tool that Claude Code reports with. */
export function reportedFindings(input: unknown): Finding[] | undefined {
  const { findings } = (input ?? {}) as { findings?: unknown }
  if (!Array.isArray(findings)) return
  return findings.flatMap((x: Record<string, unknown> | null) => {
    if (typeof x?.file !== 'string' || typeof x.summary !== 'string') return []
    return [
      {
        level: typeof x.severity === 'string' ? urgent[x.severity] : undefined,
        title: typeof x.short_summary === 'string' && x.short_summary ? x.short_summary : x.summary,
        file: x.file,
        line: typeof x.line === 'number' && x.line > 0 ? x.line : undefined,
        body: [x.short_summary ? x.summary : '', x.failure_scenario]
          .filter((y): y is string => typeof y === 'string' && !!y)
          .join('\n\n')
      }
    ]
  })
}
