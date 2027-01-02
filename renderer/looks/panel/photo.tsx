import { useEffect, useState } from 'react'
import { ImageOff, Image as Picture } from 'lucide-react'
import { addressOf, between } from '../../../core/looks/between'
import type { Picked } from '../../../core/looks/edits'
import { shared } from '../../../core/looks/number'
import { amount, parts } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { ask, change, send, useDesk } from './bridge'
import { Nine, Select } from './fields'

const behind = (x: Picked) => x.photo?.kind === 'background'
/** How it fills its frame, in the words of a picture, also where it lies behind something. */
function fitOf(x: Picked) {
  if (!behind(x)) return x.values['object-fit']
  const size = x.values['background-size'] ?? ''
  return size === '100% 100%' ? 'fill' : /^auto/.test(size) ? 'none' : size
}
const fitted = (x: Picked, fit: string) =>
  behind(x)
    ? {
        'background-size': { fill: '100% 100%', none: 'auto' }[fit] ?? fit,
        'background-repeat': 'no-repeat'
      }
    : { 'object-fit': fit }
function spotOf(x: Picked) {
  const at = parts(x.values[behind(x) ? 'background-position' : 'object-position'] ?? '', ' ').map(amount)
  return at.length === 2 && at.every((n) => n !== undefined && n % 50 === 0)
    ? { x: at[0]! / 50, y: at[1]! / 50 }
    : undefined
}
export function Photo({ open, setOpen }: { open: boolean; setOpen: (on: boolean) => void }) {
  const { picks } = useDesk()
  const [first] = picks
  const photo = first?.photo
  const at = picks.map(spotOf)
  return (
    <>
      {photo && (
        <div className="photo">
          <span className="thumb" data-photo={photo.src ? 'seen' : 'none'}>
            {photo.src ? <img src={photo.src} alt="" /> : photo.broken ? <ImageOff /> : <Picture />}
          </span>
          <div>
            <small className="clip" title={photo.name}>
              {photo.name === 'data:' ? tr('lookInPage') : photo.name}
            </small>
            {photo.width > 0 && (
              <small>
                {photo.width} × {photo.height}
              </small>
            )}
          </div>
        </div>
      )}
      <div className="pair">
        <button
          type="button"
          className="plain"
          data-id="lookPictures"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {tr('lookSwap')}
        </button>
        <button
          type="button"
          className="plain"
          data-id="lookPhotoBack"
          disabled={!photo?.changed}
          onClick={() =>
            send({
              do: 'back',
              id: first.id,
              keys: behind(first)
                ? ['background-image', 'background-size', 'background-position', 'background-repeat']
                : [],
              what: behind(first) ? undefined : 'picture'
            })
          }
        >
          {tr('lookPhotoBack')}
        </button>
      </div>
      {photo?.broken && photo.changed && <small className="note">{tr('lookPhotoBlocked')}</small>}
      {open && first && <Shots pick={first} close={() => setOpen(false)} />}
      {photo && (
        <div className="beside">
          <div>
            <Select
              name="object-fit"
              label={tr('lookFit')}
              value={shared(picks.map(fitOf))}
              changed={picks.some(
                (x) => x.was['object-fit'] !== undefined || x.was['background-size'] !== undefined
              )}
              options={[
                ['cover', tr('fitCover')],
                ['contain', tr('fitContain')],
                ['fill', tr('fitFill')],
                ['none', tr('fitNone')]
              ]}
              choose={(fit) => change(picks, (x) => fitted(x, fit))}
            />
          </div>
          <Nine
            name="photoAt"
            label={tr('lookPhotoAt')}
            at={shared(at.map((x) => JSON.stringify(x))) === undefined ? undefined : at[0]}
            choose={(x, y) =>
              change(picks, (one) => ({
                [behind(one) ? 'background-position' : 'object-position']: `${x * 50}% ${y * 50}%`,
                // Stretched to its frame it has no place to go.
                ...(fitOf(one) === 'fill' && fitted(one, 'cover'))
              }))
            }
          />
        </div>
      )}
    </>
  )
}
/** Pictures that are in the project already. Others would have to be brought there first. */
function Shots({ pick, close }: { pick: Picked; close: () => void }) {
  const { paper } = useDesk()
  const [q, setQ] = useState('')
  const [files, setFiles] = useState<string[]>()
  const wanted = q.trim()
  useEffect(() => {
    let live = true
    // Only so many are answered with, so what is looked for is said before they are counted.
    const timer = setTimeout(
      () =>
        void ask({ ask: 'files', q: wanted }).then((found) => {
          if (live) setFiles(((found as { file: string }[] | undefined) ?? []).map((x) => x.file))
        }),
      wanted ? 120 : 0
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [wanted])
  const shown = files?.slice(0, 24)
  function choose(file: string, src: string) {
    // A file leads to its pictures from where it is itself.
    const name = paper ? between(paper, file) : file
    send({ do: 'picture', id: pick.id, src: paper === undefined ? src : addressOf(name), name })
    close()
  }
  if (paper === '') return <small className="note">{tr('lookNoPictures')}</small>
  return (
    <div className="shots">
      <label className="field">
        <input
          autoFocus
          type="search"
          value={q}
          maxLength={200}
          placeholder={tr('searchFiles')}
          aria-label={tr('searchFiles')}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      <div>
        {shown?.map((file) => (
          <Shot key={file} {...{ file, choose }} />
        ))}
        {shown && !shown.length && <small>{tr('lookNoPicture')}</small>}
      </div>
    </div>
  )
}
function Shot({ file, choose }: { file: string; choose: (file: string, src: string) => void }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let live = true
    void ask({ ask: 'image', file }).then((x) => live && typeof x === 'string' && setSrc(x))
    return () => {
      live = false
    }
  }, [file])
  return (
    <button type="button" title={file} disabled={!src} onClick={() => choose(file, src)}>
      {src && <img src={src} alt="" />}
      <small className="clip">{file.split('/').pop()}</small>
    </button>
  )
}
