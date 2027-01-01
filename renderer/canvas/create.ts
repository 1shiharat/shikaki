import { folderChanged } from '../git/rewind'
import { tr } from '../i18n'
import { toast } from '../shell/toast'

/** An empty canvas in the folder of the conversation, under the first name that is free. */
export async function newCanvas(sid: number) {
  const { call } = window.shikaki
  const taken = await call('list', { sid, file: '.' }).then(
    (list) => new Set(list.map((x) => x.name.toLowerCase())),
    () => new Set<string>()
  )
  for (let i = 1; i < 1000; i++) {
    const file = `canvas${i > 1 ? '-' + i : ''}.canvas`
    if (taken.has(file)) continue
    try {
      await call('newNote', { sid, file })
      document.dispatchEvent(new Event(folderChanged))
      return file
    } catch {
      break
    }
  }
  toast(tr('canvasNotMade'), { kind: 'error' })
}
