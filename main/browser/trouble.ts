import type { PageTrouble } from '../../shared/browser'

const MOST = 50
/** Errors a page wrote down, for the person. What agents may read is kept elsewhere. */
export function troubles(changed: () => void) {
  let list: PageTrouble[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  // A page in trouble can write hundreds of lines in a moment.
  const soon = () => {
    timer ??= setTimeout(() => {
      timer = undefined
      changed()
    }, 150)
  }
  return {
    list: () => list.map((x) => ({ ...x })),
    count: () => list.length,
    add(text: string, source: string, line: number) {
      const short = text.trim().slice(0, 1000)
      const at = source && /^(?:https?|webpack|blob):/i.test(source) ? source.slice(0, 300) + ':' + line : ''
      if (!short) return
      const same = list.find((x) => x.text === short && x.at === at)
      if (same) same.times++
      else if (list.length < MOST) list.push({ text: short, at, times: 1 })
      else return
      soon()
    },
    clear() {
      list = []
    }
  }
}
export type Troubles = ReturnType<typeof troubles>
