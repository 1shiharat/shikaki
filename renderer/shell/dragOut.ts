import type { DragEvent as Dragged } from 'react'
import { tr } from '../i18n'
import { fileDrag } from './drag'
import { toast } from './toast'

const most = 20
/**
 * Files leave as real files, so that any program takes them. The system carries them from then on, and they
 * come back into this window as files of its own, which is why those that left are remembered here.
 */
let away: { sid: number; files: string[] } | undefined
export function dragOut(e: Dragged, what: { sid: number; files: string[] } | { download: number }) {
  e.preventDefault()
  e.stopPropagation()
  const sent = 'files' in what ? { ...what, files: what.files.slice(0, most) } : what
  away = 'files' in sent ? sent : undefined
  void window.shikaki.call('dragOut', sent).catch(() => {
    away = undefined
    toast(tr('dragFailed'), { kind: 'error' })
  })
}
/** The path below a folder, without a line at its end. Empty for what lies elsewhere. */
export function below(root: string, path: string) {
  const file = path.replace(/(?::\d+)+$/, '')
  const base = root.replace(/[\\/]+$/, '')
  const inside = file.startsWith(base + '/') || file.startsWith(base + '\\')
  if (inside) return file.slice(base.length + 1)
  return /^(?:[\\/~]|[a-z]:)/i.test(file) ? '' : file
}
/** Whether files of this conversation are on their way over the window. */
export const carries = (data: DataTransfer, sid: number) =>
  data.types.includes(fileDrag) || (away?.sid === sid && data.types.includes('Files'))
/** Their paths below the folder of the conversation. Empty when something else arrives. */
export function filesOf(data: DataTransfer, sid: number) {
  const path = data.getData(fileDrag)
  if (path) return [path]
  if (away?.sid !== sid) return []
  const names = new Set([...data.files].map((x) => x.name))
  return away.files.filter((x) => names.has(x.split(/[\\/]/).pop()!))
}
// The next press begins something new.
window.addEventListener('pointerdown', () => (away = undefined), true)
