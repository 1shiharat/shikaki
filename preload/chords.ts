import { ipcRenderer } from 'electron'

/*
 * Two keys of the app that pages may want for themselves. The app hears of them only after the page had its turn
 * and did nothing with them. It stands alone, because a page in its sandbox loads no other files.
 */
addEventListener(
  'keydown',
  (e) => {
    const key = e.key.toLowerCase()
    if (!e.isTrusted || !(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey || (key !== 'e' && key !== 'd'))
      return
    addEventListener(
      'keydown',
      (late) => {
        if (late === e && !e.defaultPrevented) ipcRenderer.send('chord', key)
      },
      { once: true }
    )
  },
  true
)
