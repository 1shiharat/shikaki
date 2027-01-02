import { inside, painted, type Inside } from './engine'

// Built on its own and put into a page, into a world where its scripts cannot reach it.
declare global {
  var __shikakiNotes: { begin: () => void; end: () => Promise<void>; now?: Inside } | undefined
}
const made: NonNullable<typeof globalThis.__shikakiNotes> = {
  /** A page that comes back from the memory of the browser may still have one. */
  begin() {
    made.now?.stop()
    made.now = inside()
  },
  /** Waits until it is gone from the screen too, for the picture that may be taken next. */
  async end() {
    made.now?.stop()
    made.now = undefined
    await painted()
  }
}
// A link with that name would be found there as well.
if (!Object.hasOwn(globalThis, '__shikakiNotes')) globalThis.__shikakiNotes = made
// Going back can bring the page as it was, and then it must not show notes of long ago.
addEventListener('pagehide', () => void globalThis.__shikakiNotes?.end())
