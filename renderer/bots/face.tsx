import { useEffect, useState, type ReactNode } from 'react'
import { faceOf, type Face as Parts } from '../../core/bots/face'
import type { Bot } from '../../shared/bots'
import { tr } from '../i18n'
import type { State } from '../sidebar/rows'

const heads: Record<Parts['head'], ReactNode> = {
  round: <circle cx="24" cy="26" r="13.5" />,
  soft: <rect x="10.5" y="13" width="27" height="26" rx="9" />,
  egg: <path d="M24 11.5c7.6 0 13 7.4 13 15.2S31.4 40 24 40s-13-5.5-13-13.3S16.4 11.5 24 11.5Z" />,
  wide: <rect x="8" y="16" width="32" height="21.5" rx="10.7" />,
  bean: (
    <path d="M16.5 13.5c4-2.6 8.5.4 12.5.2 6.5-.3 9.5 5.3 9 12.5-.5 8-6 13.3-14 13.3S10 34.5 10 26.5c0-5.5 2.5-10.4 6.5-13Z" />
  ),
  dome: <path d="M10.5 27c0-8.3 5.7-14 13.5-14s13.5 5.7 13.5 14v6.5a5 5 0 0 1-5 5h-17a5 5 0 0 1-5-5Z" />
}
const tops: Record<Parts['top'], ReactNode> = {
  none: null,
  antenna: (
    <g className="faceSway">
      <path d="M24 14V7.5" className="faceLine" />
      <circle cx="24" cy="6.5" r="2.5" />
    </g>
  ),
  ears: (
    <>
      <circle cx="13" cy="14.5" r="4.7" />
      <circle cx="35" cy="14.5" r="4.7" />
    </>
  ),
  points: (
    <>
      <path d="M11.5 21 11 8.5 21 14.5Z" strokeWidth="2.5" strokeLinejoin="round" stroke="currentColor" />
      <path d="M36.5 21 37 8.5 27 14.5Z" strokeWidth="2.5" strokeLinejoin="round" stroke="currentColor" />
    </>
  ),
  sprout: (
    <g className="faceSway">
      <path d="M24 14.5V9" className="faceLine" />
      <path d="M24 9.5c0-3.7 2.6-5.7 7-5.7 0 4-2.6 6-7 5.7ZM24 11c0-3-2.1-4.7-5.8-4.7 0 3.3 2.2 5 5.8 4.7Z" />
    </g>
  ),
  tuft: <path d="M18 15.5c-1-5 2-8.5 6.5-9-1 2-.5 3.3.6 4.3 1.3-1.7 3.2-2.3 5.4-2-1.5 1.7-1.3 4-.5 6.7Z" />,
  fins: (
    <>
      <rect x="5.5" y="21.5" width="5.5" height="10" rx="2.7" />
      <rect x="37" y="21.5" width="5.5" height="10" rx="2.7" />
    </>
  )
}
const eye = (x: number, rx: number, ry: number) => <ellipse key={x} cx={x} cy="25.5" rx={rx} ry={ry} />
const eyes: Record<Parts['eyes'], ReactNode> = {
  dots: [eye(19, 2, 2), eye(29, 2, 2)],
  tall: [eye(19.5, 1.8, 3.2), eye(28.5, 1.8, 3.2)],
  wide: [eye(17.5, 2.7, 2.7), eye(30.5, 2.7, 2.7)],
  glasses: (
    <>
      {[eye(18.5, 1.7, 1.7), eye(29.5, 1.7, 1.7)]}
      <g className="faceGlass">
        <circle cx="18.5" cy="25.5" r="4.6" />
        <circle cx="29.5" cy="25.5" r="4.6" />
        <path d="M23.1 25.5h1.8" />
      </g>
    </>
  ),
  visor: (
    <>
      <rect x="14" y="20.8" width="20" height="9.4" rx="4.7" className="faceVisor" />
      <g className="faceGlow">{[eye(19.5, 1.8, 1.8), eye(28.5, 1.8, 1.8)]}</g>
    </>
  ),
  one: (
    <>
      <circle cx="24" cy="24.5" r="5.6" className="facePlate" />
      <circle cx="24" cy="24.5" r="2.8" />
    </>
  )
}
const mouths: Record<Parts['mouth'], ReactNode> = {
  smile: <path d="M20.5 32c1.9 2 5.1 2 7 0" />,
  line: <path d="M21.5 32.7h5" />,
  small: <circle cx="24" cy="32.6" r="1.3" className="faceFull" />,
  none: null
}
const marks: Record<Parts['mark'], ReactNode> = {
  none: null,
  cheeks: (
    <>
      <circle cx="14.7" cy="30.5" r="1.9" />
      <circle cx="33.3" cy="30.5" r="1.9" />
    </>
  ),
  freckles: (
    <>
      <circle cx="16" cy="30.5" r=".9" />
      <circle cx="18.5" cy="31.7" r=".9" />
      <circle cx="29.5" cy="31.7" r=".9" />
      <circle cx="32" cy="30.5" r=".9" />
    </>
  ),
  brow: null
}

/** Pictures by bot and moment of change. Each is fetched once. */
const pictures = new Map<string, Promise<string>>()
function usePicture(id: number, changed: number) {
  const [src, set] = useState('')
  useEffect(() => {
    if (!changed) return set('')
    const key = id + ':' + changed
    let found = pictures.get(key)
    if (!found) {
      found = window.shikaki.call('bots', { command: { do: 'picture', id } }).then((x) => x.picture ?? '')
      pictures.set(key, found)
      found.catch(() => pictures.delete(key))
    }
    let live = true
    found.then(
      (x) => live && set(x),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [id, changed])
  return src
}
type Look = Pick<Bot, 'hue' | 'seed'>
/** The face without a frame of its own. A picture, when there is one, takes the place of the drawing. */
export function DrawnFace({ hue, seed, src, size = 28 }: Look & { src?: string; size?: number }) {
  const face = faceOf(seed)
  return (
    <span className="face" data-hue={hue} style={{ width: size, height: size }} aria-hidden="true">
      {src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        <svg viewBox="3 3 42 42">
          <g className="faceBody">
            <g>{tops[face.top]}</g>
            {heads[face.head]}
            <g className="faceMark">{marks[face.mark]}</g>
            <g className="faceEyes">{eyes[face.eyes]}</g>
            <g className="faceMouth">{mouths[face.mouth]}</g>
          </g>
        </svg>
      )}
    </span>
  )
}
/** A bot at a glance: who it is, and whether it works, waits or rests. */
export function BotFace({
  bot,
  state,
  size
}: {
  bot: Pick<Bot, 'id' | 'hue' | 'seed' | 'picture' | 'paused'>
  state?: State
  size?: number
}) {
  const src = usePicture(bot.id, bot.picture)
  const shown = bot.paused ? 'paused' : state
  const said = bot.paused ? 'botPaused' : state
  return (
    <span className="faceBox" data-state={shown}>
      <DrawnFace {...bot} src={src} size={size} />
      {said && !['new', 'done'].includes(said) && (
        <i className="faceState" role="img" aria-label={tr(said)} />
      )}
    </span>
  )
}
/** Reads a picture and keeps the middle of it, small and square. */
export async function toPicture(file: Blob) {
  const image = await createImageBitmap(file)
  const side = Math.min(image.width, image.height)
  if (side < 32) throw Error('Too small')
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.min(256, side)
  canvas
    .getContext('2d')!
    .drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      canvas.width,
      canvas.width
    )
  image.close()
  return canvas.toDataURL('image/webp', 0.88)
}
