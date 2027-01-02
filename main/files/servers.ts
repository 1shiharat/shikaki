import { stripVTControlCharacters } from 'node:util'
import { apart } from '../../core/text/terminal'

// Suggestions only. No network access, even when untrusted output contains URLs.
export function developmentPorts(outputs: string[]) {
  const candidates = new Set<number>()
  for (const text of outputs) {
    const lines = stripVTControlCharacters(apart(text.slice(-150000)))
    for (const [, raw] of lines.matchAll(
      /\bhttps?:\/\/(?:localhost|127\.0\.0\.1):([0-9]{1,5})(?=$|[\s/?#])/gi
    )) {
      const port = Number(raw)
      if (port > 0 && port < 65536) candidates.add(port)
    }
  }
  return [...candidates].slice(-30)
}
