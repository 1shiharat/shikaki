import type { Store } from '../context'
import { createHash } from 'node:crypto'
import { lstatSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

export function inspectFolder(s: Store, root: string) {
  try {
    if (isAbsolute(root)) {
      const path = realpathSync.native(root)
      const info = statSync(path, { bigint: true })
      if (info.isDirectory()) {
        const hash = createHash('sha256').update([path, info.dev, info.ino, info.birthtimeNs].join('\0'))
        // Do not invoke Git before consent. Include outer markers even when a nearer one is invalid.
        const repositories: string[] = []
        for (let dir = dirname(path); dir !== path; dir = dirname(dir)) {
          const marker = lstatSync(join(dir, '.git'), { bigint: true, throwIfNoEntry: false })
          if (marker) {
            const parent = statSync(dir, { bigint: true })
            repositories.push(dir)
            hash.update(
              [
                '',
                dir,
                parent.dev,
                parent.ino,
                parent.birthtimeNs,
                marker.dev,
                marker.ino,
                marker.birthtimeNs
              ].join('\0')
            )
          }
          if (dir === dirname(dir)) break
        }
        const id = hash.digest('hex')
        return { id, path, repositories, accepted: s.read('trusted:' + root, '') === id }
      }
    }
  } catch {
    return { id: '', path: root, accepted: false }
  }
  return { id: '', path: root, accepted: false }
}
export function trustFolder(s: Store, root: string, identity: string) {
  const current = inspectFolder(s, root)
  if (!identity || current.id !== identity) throw Error('Folder changed')
  s.set('trusted:' + root, identity)
  return true
}
export function trustedRoot(s: Store, root: string) {
  const current = inspectFolder(s, root)
  if (!current.accepted) throw Error('Folder trust required')
  return current.path
}
