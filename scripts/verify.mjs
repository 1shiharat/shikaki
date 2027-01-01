import fs from 'node:fs'
import path from 'node:path'
import { sources } from './sources.mjs'
import assert from 'node:assert/strict'
if (fs.existsSync('scripts/coverage.mjs')) await import('./coverage.mjs')
// Pictures of the screens are renewed for a release, and not with every change of the screens.
if (process.env.RELEASE) await import('./screens.mjs')
for (const file of sources().filter(
  (f) => f.endsWith('.md') && !/^docs\/(?:BRIEF|REVIEW|PARITY|STATUS|DECISIONS)/.test(f)
)) {
  for (const [, link] of fs.readFileSync(file, 'utf8').matchAll(/\]\(([^) \n]+)\)/g)) {
    if (/^(https?:|#)/.test(link)) continue
    const resolved = path.join(path.dirname(file), decodeURIComponent(link.split('#')[0]))
    assert.ok(!resolved.startsWith('..') && fs.existsSync(resolved), file + ' → ' + resolved)
  }
}
