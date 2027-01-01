import { useState } from 'react'
import {
  Camera,
  Check,
  ChevronDown,
  Laptop,
  Link2,
  Monitor,
  MonitorSmartphone,
  Plus,
  Proportions,
  RotateCcwSquare,
  Smartphone,
  Tablet,
  X
} from 'lucide-react'
import {
  firstFrames,
  frameLimits,
  isPhone,
  maxFrames,
  nextFrame,
  screenOf,
  screens,
  turned,
  type Frame,
  type Screen,
  type Spot
} from '../../shared/frames'
import { tr } from '../i18n'
import { openMenu, type MenuItem } from '../shell/menu'

/** How the browser of one conversation shows its page. */
export type Stage = { apart: boolean; linked: boolean; frames: Frame[] }
export const firstStage = (): Stage => ({ apart: false, linked: true, frames: firstFrames() })

const names: Record<Screen, 'screenWide' | 'desktop' | 'laptop' | 'tablet' | 'phone' | 'smallPhone'> = {
  wide: 'screenWide',
  desktop: 'desktop',
  laptop: 'laptop',
  tablet: 'tablet',
  phone: 'phone',
  smallPhone: 'smallPhone'
}
const icons = {
  wide: Monitor,
  desktop: Monitor,
  laptop: Laptop,
  tablet: Tablet,
  phone: Smartphone,
  smallPhone: Smartphone
}
export const sizeOf = (frame: Frame) => frame.width + ' × ' + frame.height
/** What a frame is called everywhere, with its size. A size of one's own has no other name. */
export const frameName = (frame: Frame) => {
  const id = screenOf(frame)
  return id ? tr(names[id]) + ' ' + sizeOf(frame) : sizeOf(frame)
}
/** Choices about all frames, shared by the heading of each frame and the menu of the browser. */
export function stageMenu(stage: Stage, change: (next: Stage) => void): MenuItem[] {
  const { frames, linked } = stage
  return [
    {
      label: tr('addFrame'),
      id: 'addFrame',
      icon: <Plus />,
      disabled: frames.length >= maxFrames,
      run: () => change({ ...stage, frames: [...frames, nextFrame(frames)] })
    },
    {
      label: tr('linkScroll'),
      id: 'linkScroll',
      icon: <Link2 />,
      checked: linked,
      disabled: frames.length < 2,
      run: () => change({ ...stage, linked: !linked })
    }
  ]
}

export function FrameHead({
  stage,
  index,
  spot,
  loading,
  failed,
  change,
  capture
}: {
  stage: Stage
  index: number
  spot: Spot
  loading: boolean
  failed?: string
  change: (next: Stage) => void
  capture: () => void
}) {
  const [sizing, setSizing] = useState(false)
  const frame = stage.frames[index]
  const id = screenOf(frame)
  const Icon = id ? icons[id] : isPhone(frame) ? Smartphone : Proportions
  const put = (next: Frame) =>
    change({ ...stage, frames: stage.frames.map((f, i) => (i === index ? next : f)) })
  const { x, y, width } = spot.page
  const place = { left: x, top: y, width }
  if (sizing)
    return (
      <form
        className="frameHead frameSize"
        style={place}
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          put({ width: Number(data.get('width')), height: Number(data.get('height')) })
          setSizing(false)
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          setSizing(false)
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setSizing(false)
        }}
      >
        {(['width', 'height'] as const).map((side, i) => (
          <input
            key={side}
            name={side}
            type="number"
            required
            autoFocus={!i}
            min={frameLimits.least}
            max={frameLimits.most}
            defaultValue={frame[side]}
            aria-label={tr(side === 'width' ? 'frameWidth' : 'frameHeight')}
            onFocus={(e) => e.target.select()}
          />
        ))}
        <button className="iconButton" title={tr('done')}>
          <Check />
        </button>
      </form>
    )
  return (
    <header className="frameHead" style={place} data-loading={loading} data-failed={!!failed}>
      <button
        className="frameName"
        data-frame={index}
        title={failed || undefined}
        aria-label={frameName(frame)}
        onClick={(e) =>
          openMenu(e, [
            ...screens.map((s): MenuItem => {
              const Shape = icons[s.id]
              return {
                label: tr(names[s.id]),
                id: 'screen-' + s.id,
                icon: <Shape />,
                hint: sizeOf(s),
                checked: s.id === id,
                run: () => put({ width: s.width, height: s.height })
              }
            }),
            {
              label: tr('customSize'),
              id: 'customSize',
              icon: <Proportions />,
              hint: id ? undefined : sizeOf(frame),
              checked: !id,
              run: () => setSizing(true)
            },
            '-',
            { label: tr('captureFrame'), id: 'captureFrame', icon: <Camera />, run: capture },
            ...stageMenu(stage, change),
            '-',
            {
              label: tr('removeFrame'),
              id: 'removeFrame',
              icon: <X />,
              disabled: stage.frames.length < 2,
              run: () => change({ ...stage, frames: stage.frames.filter((_, i) => i !== index) })
            }
          ])
        }
      >
        <Icon />
        <b className="tabular">{id ? tr(names[id]) : sizeOf(frame)}</b>
        {id && <span className="tabular">{sizeOf(frame)}</span>}
        <ChevronDown />
      </button>
      <small className="tabular">{Math.round(spot.scale * 100)}%</small>
      <button
        className="iconButton"
        data-id="turnScreen"
        title={tr('turnScreen')}
        onClick={() => put(turned(frame))}
      >
        <RotateCcwSquare />
      </button>
    </header>
  )
}
export const StageIcon = MonitorSmartphone

/** Puts the pages side by side into one picture, each with the size it was seen in. */
export async function pictureOf(images: string[], frames: Frame[], spots: Spot[]) {
  const sharp = 2
  const head = 26
  const edge = 14
  const left = Math.min(...spots.map((s) => s.page.x))
  const top = Math.min(...spots.map((s) => s.page.y)) - head
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(
    (Math.max(...spots.map((s) => s.page.x + s.page.width)) - left + edge * 2) * sharp
  )
  canvas.height = Math.round(
    (Math.max(...spots.map((s) => s.page.y + s.page.height)) - top + edge * 2) * sharp
  )
  const pen = canvas.getContext('2d')
  if (!pen) return ''
  pen.scale(sharp, sharp)
  // Plain paper in every theme, because the picture is read outside of the app.
  pen.fillStyle = '#eef1ef'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.fillStyle = '#232824'
  pen.font = '600 12px ' + getComputedStyle(document.body).fontFamily
  for (const [i, { page }] of spots.entries()) {
    const x = page.x - left + edge
    const y = page.y - top + edge
    pen.fillText(frameName(frames[i]), x, y - 10, page.width)
    if (!images[i]) continue
    const image = new Image()
    image.src = images[i]
    await image.decode()
    pen.drawImage(image, x, y, page.width, page.height)
  }
  return canvas.toDataURL('image/jpeg', 0.88)
}
