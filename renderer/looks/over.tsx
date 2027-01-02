import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { LookAt } from '../../shared/browser'
import { useCovered } from '../shell/covered'

type Still = { src: string; x: number; y: number; width: number; height: number }
const { call } = window.shikaki
/** The panel is a view of its own. It goes where its page goes, and leaves a picture when it has to step aside. */
export function PanelOver({
  at,
  surface,
  shown,
  round
}: {
  at: LookAt
  surface: React.RefObject<HTMLDivElement | null>
  /** Whether the page below it is there to be seen. */
  shown: boolean
  /** Counts up when the page was put in its place anew. */
  round?: unknown
}) {
  const covered = useCovered(surface)
  const [stills, setStills] = useState<Still[]>()
  const place = { sid: at.sid, page: at.page, paper: at.paper }
  const key = JSON.stringify(place)
  useEffect(() => {
    if (!covered) return setStills(undefined)
    let live = true
    void call('freezeLooks', place)
      .then((x) => live && setStills(x))
      .catch(() => live && setStills([]))
    return () => {
      live = false
    }
  }, [covered, key])
  const on = shown && !stills
  useEffect(() => {
    // While its picture is being taken it stays where it is.
    if (covered && !stills) return
    void call('placeLooks', { ...place, shown: on }).catch(() => undefined)
  }, [on, covered, !!stills, key, round])
  useEffect(
    () => () => {
      void call('placeLooks', { ...place, shown: false }).catch(() => undefined)
    },
    [key]
  )
  return stills && surface.current
    ? createPortal(
        stills
          .filter((x) => x.src)
          .map(({ src, x, y, width, height }, i) => (
            <img key={i} className="lookStill" src={src} alt="" style={{ left: x, top: y, width, height }} />
          )),
        surface.current
      )
    : null
}
