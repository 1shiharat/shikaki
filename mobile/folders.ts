import { useMemo } from 'react'
import type { PhoneList } from '../shared/phone'
import { folderName } from '../renderer/sidebar/rows'

/** The folders where something may begin, the one used last first. */
export function useFolders({ talks, projects }: Pick<PhoneList, 'talks' | 'projects'>) {
  return useMemo(() => {
    const latest = new Map<number, number>()
    for (const t of talks) latest.set(t.project, Math.max(t.updated, latest.get(t.project) ?? 0))
    const open = projects
      .filter((p) => p.trusted)
      .sort((a, b) => (latest.get(b.id) ?? 0) - (latest.get(a.id) ?? 0))
    const names = open.map((p) => folderName(p.root))
    // Folders with the same name are told apart by the one they are in.
    return open.map((p, i) => ({
      id: p.id,
      name:
        names.filter((x) => x === names[i]).length > 1 ? p.root.split(/[\\/]/).slice(-2).join('/') : names[i]
    }))
  }, [projects])
}
