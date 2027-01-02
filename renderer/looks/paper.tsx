import { useEffect, useMemo, useRef, useState } from 'react'
import { MonitorSmartphone } from 'lucide-react'
import { tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { closePaper, paperOf, showPaper, type Paper } from './papers'
import { PanelOver } from './over'
import { usePlaced } from './place'
import { empty } from './source'
import { look, onLooks, onSaid, useLooking } from './store'

const widths = [
  [undefined, 'wideFit'],
  [1280, 'wideComputer'],
  [820, 'wideTablet'],
  [390, 'widePhone']
] as const
/** A file the way it looks, to be changed there. Everything that is changed goes into its text at once. */
export function PaperView({
  sid,
  file,
  name,
  body,
  save,
  leave
}: {
  sid: number
  /** Names the document, and the file it is where it is one. */
  file: string
  name: string
  body: string
  save: () => void
  leave: () => void
}) {
  const surface = useRef<HTMLDivElement>(null)
  const [paper, setPaper] = useState<Paper | undefined>(() => paperOf(sid, file))
  const [failed, setFailed] = useState(false)
  const [round, again] = useState(0)
  const [wide, setWide] = useState(paper?.wide)
  const nothing = useMemo(() => empty(paper?.base ?? body), [paper?.base])
  const ready = !!paper?.ready
  const looking = useLooking({ sid, paper: paper?.id ?? -1 })
  // Words that are still being written there would be gone with it.
  const busy = !!looking?.state.typing && !!paperOf(sid, file)?.ready
  useEffect(() => {
    if (busy) return
    let live = true
    // What a person types into the same file elsewhere arrives in many small pieces.
    const own = paperOf(sid, file)
    const timer = setTimeout(
      () =>
        void showPaper(sid, file, name, body)
          .then((x) => {
            if (!live) return
            setFailed(!x.ready)
            setPaper(x)
            again((n) => n + 1)
          })
          .catch(() => live && setFailed(true)),
      own?.ready && own.body !== body ? 250 : 0
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [sid, file, body, busy])
  const latest = useRef({ save, leave })
  latest.current = { save, leave }
  useEffect(
    () =>
      onLooks((at, state) => {
        if (!paper || at.paper !== paper.id) return
        if (!state) {
          setPaper(undefined)
          setFailed(true)
        }
      }),
    [paper]
  )
  useEffect(
    () =>
      onSaid((said) => {
        if (!paper || said.paper !== paper.id) return
        if (said.say === 'save') latest.current.save()
        if (said.say === 'leave') latest.current.leave()
      }),
    [paper]
  )
  if (paper) paper.wide = wide
  const { still, visible } = usePlaced(surface, paper?.id, {
    ready,
    wide,
    round,
    placed: (by) => look({ sid, paper: paper!.id }, { do: 'scale', by })
  })
  const at = { sid, paper: paper?.id ?? -1 }
  return (
    <div className="paperPane">
      <div className="browserSurface paperSurface" ref={surface} data-live={visible}>
        {still && <img src={still} alt="" />}
        {!ready && (
          <div className="paneEmpty" role="status">
            <p>{tr(failed ? 'paperFailed' : 'loading')}</p>
            {failed && (
              <button
                onClick={() => {
                  setFailed(false)
                  if (paper) closePaper(paper)
                  void showPaper(sid, file, name, body)
                    .then((x) => {
                      setPaper(x)
                      setFailed(!x.ready)
                      again((n) => n + 1)
                    })
                    .catch(() => setFailed(true))
                }}
              >
                {tr('tryAgain')}
              </button>
            )}
          </div>
        )}
      </div>
      {!!paper?.missed && (
        <div className="paneNote" role="status">
          {tr('paperMissed').replace('{n}', () => String(paper.missed))}
        </div>
      )}
      {ready && looking && (
        <div className="paperFoot">
          <small className="grow">{tr(nothing ? 'paperEmpty' : 'paperNote')}</small>
          <button
            data-id="paperWide"
            title={tr('paperWidth')}
            onClick={(e) =>
              openMenu(
                e,
                widths.map(([size, label]) => ({
                  label: tr(label),
                  id: 'wide-' + (size ?? 'fit'),
                  hint: size ? size + ' px' : undefined,
                  checked: wide === size,
                  run: () => setWide(size)
                }))
              )
            }
          >
            <MonitorSmartphone />
            {wide ? wide + ' px' : tr('wideFit')}
          </button>
        </div>
      )}
      {paper && looking && <PanelOver {...{ at, surface, round }} shown={ready} />}
    </div>
  )
}
