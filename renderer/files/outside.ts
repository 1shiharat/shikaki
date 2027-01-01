import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import type { MenuItem } from '../shell/menu'
import { toast } from '../shell/toast'

/** Opens a file the way the computer opens it. What may start something is only opened by someone who says so. */
export async function openOutside(run: Run, sid: number, file: string) {
  if ((await run('openOutside', { sid, file })) !== 'program') return
  const text = tr('startsProgram') + '\n' + file
  if (await verify(text, true, tr('openAnyway'), tr('cancelChoice'), true))
    await run('openOutside', { sid, file, sure: true })
}
/** Keeps what is there now under another name, and says where it went. */
export async function saveCopy(
  run: Run,
  copy: { sid: number; file?: string; name?: string; body?: string },
  then: { open?: (file: string) => void; same?: () => void }
) {
  const kept = await run('saveCopy', copy)
  if (!kept) return
  if (kept.same) return then.same?.()
  if (!kept.name) return
  const { file } = kept
  toast(
    tr('copySaved').replace('{name}', () => kept.name!),
    {
      kind: 'done',
      action: file && then.open ? { label: tr('openFile'), run: () => then.open!(file) } : undefined
    }
  )
}
export const outsideItems = (run: Run, sid: number, file: string, dir = false): (MenuItem | false)[] => [
  !dir && { label: tr('openUsual'), id: 'openOutside', run: () => void openOutside(run, sid, file) },
  { label: tr('showInFolder'), id: 'showFile', run: () => void run('showFile', { sid, file }) }
]
