import { useEffect } from 'react'

/** A link for joining that was opened outside the app, until the page for it takes it. */
let waiting = ''
const ears = new Set<() => void>()
/** Kept for the next time somebody comes to the page. */
export function keep(link: string) {
  waiting = link
}
export function arrive(link: string) {
  keep(link)
  for (const ear of ears) ear()
}
export function useArrived(take: (link: string) => void) {
  useEffect(() => {
    const look = () => {
      const link = waiting
      waiting = ''
      if (link) take(link)
    }
    look()
    ears.add(look)
    return () => void ears.delete(look)
  }, [])
}
