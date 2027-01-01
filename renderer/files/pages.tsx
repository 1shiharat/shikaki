import { useEffect, useRef, useState } from 'react'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { nextPaper } from '../looks/papers'
import { usePlaced } from '../looks/place'
import { saveCopy } from './outside'

const { call, listen } = window.shikaki
/** A document with pages, in the viewer that comes with the browser: search, zoom, turn and print are its own. */
export function PagesView({
  sid,
  file,
  stamp,
  run,
  browse,
  read
}: {
  sid: number
  file: string
  /** Changes with the file, so that it is shown anew. */
  stamp?: string
  run: Run
  browse: (url: string) => void
  /** Shows only the words of it. */
  read: () => void
}) {
  const surface = useRef<HTMLDivElement>(null)
  const [paper] = useState(nextPaper)
  const [state, setState] = useState<'wait' | 'ready' | 'failed'>('wait')
  const [round, again] = useState(0)
  const [tries, retry] = useState(0)
  useEffect(() => {
    let live = true
    void call('openPages', { sid, paper, file })
      .then((ok) => {
        if (!live) return
        setState(ok ? 'ready' : 'failed')
        again((n) => n + 1)
      })
      .catch(() => live && setState('failed'))
    return () => {
      live = false
    }
  }, [sid, file, paper, stamp, tries])
  useEffect(() => () => void call('closePaper', { paper }).catch(() => undefined), [paper])
  const latest = useRef(browse)
  latest.current = browse
  useEffect(
    () =>
      listen((...[kind, data]) => {
        if (kind !== 'paperSaid' || data.paper !== paper) return
        if (data.gone) setState('failed')
        if (data.url) latest.current(data.url)
        if (data.save) void saveCopy(run, { sid, file }, {})
      }),
    [paper, sid, file]
  )
  const { still, visible } = usePlaced(surface, paper, { ready: state === 'ready', round })
  return (
    <div className="paperPane">
      <div className="browserSurface pagesSurface" ref={surface} data-live={visible}>
        {still && <img src={still} alt="" />}
        {state !== 'ready' && (
          <div className="paneEmpty" role="status">
            <p>{tr(state === 'failed' ? 'pagesFailed' : 'loading')}</p>
            {state === 'failed' && (
              <div className="paneChoices">
                <button
                  className="primary"
                  onClick={() => {
                    setState('wait')
                    retry((n) => n + 1)
                  }}
                >
                  {tr('tryAgain')}
                </button>
                <button onClick={read}>{tr('onlyWords')}</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
