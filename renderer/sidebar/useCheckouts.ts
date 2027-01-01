import { useCallback, useEffect, useRef, useState } from 'react'
import { folderChanged } from '../git/rewind'
import type { Checkouts } from '../../shared/worktree'

const none: Checkouts = { list: [], unopened: [] }
/** Git state of every folder: the remembered one at once, then the real one in the background. */
export function useCheckouts(folders: string) {
  const [checkouts, set] = useState(none)
  const reading = useRef(false),
    again = useRef(false),
    alive = useRef(true)
  const refresh = useCallback(async () => {
    if (reading.current) {
      again.current = true
      return
    }
    reading.current = true
    try {
      do {
        again.current = false
        const next = await window.shikaki.call('checkouts', {}).catch(() => undefined)
        if (next && alive.current) set(next)
      } while (again.current && alive.current)
    } finally {
      reading.current = false
    }
  }, [])
  useEffect(() => {
    alive.current = true
    void window.shikaki
      .call('checkouts', { cached: true })
      .then((value) => {
        if (alive.current) set((old) => (old === none ? value : old))
      })
      .catch(() => undefined)
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [folders, refresh])
  useEffect(() => {
    let timer = 0
    const soon = () => {
      if (document.hidden) return
      clearTimeout(timer)
      timer = window.setTimeout(refresh, 400)
    }
    window.addEventListener('focus', soon)
    document.addEventListener(folderChanged, soon)
    const stop = window.shikaki.listen((...[kind]) => {
      if (kind === 'finish') soon()
    })
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', soon)
      document.removeEventListener(folderChanged, soon)
      stop()
    }
  }, [refresh])
  return { checkouts, refresh }
}
