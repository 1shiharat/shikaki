import { realpathSync, watch, type FSWatcher } from 'node:fs'

const QUIET = 300
const LONGEST = 2000
/** What tools and servers write by themselves. A page that is loaded again must not cause the next time. */
const noise =
  /(?:^|[\\/])(?:\.git|node_modules|\.next|\.nuxt|\.svelte-kit|\.turbo|\.cache|\.vite|__pycache__|\.venv|coverage|logs?|tmp)(?:[\\/]|$)|(?:^|[\\/])\.DS_Store$|\.(?:log|tmp|swp|swx|pid|lock|sqlite3?|db)(?:-(?:wal|shm|journal))?$|~$/i
export const matters = (file: string) => !noise.test(file)

/** Watches one folder at a time and tells once things have settled, but not later than two seconds. */
export function follower(tell: (sid: number) => void) {
  let now: { sid: number; root: string; eye: FSWatcher } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let since = 0
  function stop() {
    clearTimeout(timer)
    timer = undefined
    now?.eye.close()
    now = undefined
  }
  return {
    stop,
    follow(sid: number, folder?: string) {
      if (!folder) {
        if (now?.sid === sid) stop()
        return
      }
      const root = realpathSync(folder)
      if (now?.sid === sid && now.root === root) return
      stop()
      const eye = watch(root, { recursive: true, persistent: false }, (_, file) => {
        if (now?.eye !== eye || (file && !matters(file))) return
        since = timer ? since : Date.now()
        clearTimeout(timer)
        timer = setTimeout(
          () => {
            timer = undefined
            if (now?.eye === eye) tell(sid)
          },
          Math.max(0, Math.min(QUIET, since + LONGEST - Date.now()))
        )
      })
      // The folder went away. There is nothing to follow any more.
      eye.on('error', () => now?.eye === eye && stop())
      now = { sid, root, eye }
    }
  }
}
