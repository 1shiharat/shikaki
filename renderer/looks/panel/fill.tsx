import { useState } from 'react'
import { Eye, EyeOff, Image, Minus, PaintBucket, Plus, Type } from 'lucide-react'
import { cssColor } from '../../../core/looks/color'
import {
  readGradient,
  readLayers,
  sayLayer,
  writeGradient,
  writeLayers,
  type Gradient,
  type GradientKind,
  type Layer
} from '../../../core/looks/paints'
import type { Marked } from '../../../core/looks/marks'
import type { Picked } from '../../../core/looks/edits'
import { tr } from '../../i18n'
import { change, nextRun, send, useDesk, type Desk } from './bridge'
import { Paint, toColor, useGone, type Painted } from './color'
import { Icon, isChanged } from './fields'
import { faded, Gradients, gradientWords, grey, KindOf } from './gradient'
import { marks } from './marks'
import { Menu } from './menu'

const ground = 'background-color'
const hidden = (x: Picked) => !!x.kept.ground && toColor(x.values[ground])?.a === 0
const groundOf = (x: Picked) => (hidden(x) ? x.kept.ground : x.values[ground])
/** A color that somebody has just made as thin as nothing is still there to be seen again. */
const hasGround = (x: Picked) => hidden(x) || !!x.kept.clear || (toColor(x.values[ground])?.a ?? 1) > 0
const grounded = (color: string) => ({
  styles: { [ground]: color },
  kept: { ground: '', clear: toColor(color)?.a === 0 ? '1' : '' }
})
const none = { styles: { [ground]: 'rgba(0, 0, 0, 0)' }, kept: { ground: '', clear: '' } }
const layersOf = (x: Picked) => readLayers(x.values, x.kept.layers)
/** Several elements share their layers only as far as these are the same. */
const sameLayers = (picks: Picked[]) =>
  picks.every((x) => JSON.stringify(layersOf(x)) === JSON.stringify(layersOf(picks[0])))
const named = (picks: Picked[]) => 'layers:' + picks.map((x) => x.id).join()
const book = (picks: Picked[]) => marks(named(picks), sayLayer)
const markedOf = (picks: Picked[]) => (picks[0] ? book(picks).of(layersOf(picks[0])) : [])
function put(picks: Picked[], next: Marked<Layer>[], run?: number, more?: Painted) {
  const list = book(picks).put(next)
  change(
    picks,
    () => ({ ...writeLayers(list), ...more?.styles }),
    run,
    () => ({ layers: list.some((x) => x.off) ? JSON.stringify(list) : '', ...more?.kept })
  )
}
const layerOf = (picks: Picked[], gradient: Gradient) =>
  book(picks).mark({
    image: writeGradient(gradient),
    size: 'auto',
    position: '0% 0%',
    repeat: 'repeat'
  })

/** Opens the points of a gradient. What is changed there is one step. */
function edit({ open }: Desk, mark: number, from: number) {
  const run = nextRun()
  open({
    id: 'layer-' + mark,
    from,
    title: tr('lookGradient'),
    undo: () => send({ do: 'drop', run }),
    body: (close) => <Points {...{ mark, run, close }} />
  })
}
function Points({ mark, run, close }: { mark: number; run: number; close: () => void }) {
  const { picks } = useDesk()
  const list = markedOf(picks)
  const layer = list.find((x) => x.mark === mark)
  const gradient = layer && readGradient(layer.it.image)
  useGone(!!gradient, close)
  if (!gradient) return null
  return (
    <Gradients
      name={`${named(picks)}:${mark}`}
      gradient={gradient}
      put={(next) =>
        put(
          picks,
          list.map((x) => (x === layer ? { mark, it: { ...x.it, image: writeGradient(next) } } : x)),
          run
        )
      }
      solid={(color) => {
        put(
          picks,
          list.filter((x) => x !== layer),
          run,
          grounded(cssColor({ ...(toColor(color) ?? { r: 0, g: 0, b: 0 }), a: 1 }))
        )
        close()
      }}
    />
  )
}
export function FillTools({ choosePhoto }: { choosePhoto: () => void }) {
  const desk = useDesk()
  const { picks } = desk
  const [menu, setMenu] = useState<HTMLElement>()
  const top = (el: HTMLElement) => el.getBoundingClientRect().top
  function gradient(kind: GradientKind) {
    const color = toColor(picks[0] && groundOf(picks[0]))
    const next = { ...faded(color?.a ? color : { r: 255, g: 255, b: 255, a: 1 }), kind }
    const layer = layerOf(picks, next)
    put(picks, [layer, ...markedOf(picks)])
    if (menu) edit(desk, layer.mark, top(menu))
  }
  const even = sameLayers(picks)
  return (
    <>
      <Icon
        id="lookFillAdd"
        title={tr('lookFillAdd')}
        press={(e) =>
          picks.some(hasGround)
            ? setMenu(e.currentTarget)
            : change(
                picks,
                () => grounded(grey).styles,
                undefined,
                () => grounded(grey).kept
              )
        }
      >
        <Plus />
      </Icon>
      {menu && (
        <Menu
          from={menu}
          close={() => setMenu(undefined)}
          list={[
            ...(['linear', 'radial', 'conic'] as const).map((kind) => ({
              id: 'lookAdd-' + kind,
              label: tr(gradientWords[kind]),
              disabled: !even,
              press: () => gradient(kind)
            })),
            '-',
            {
              id: 'lookAdd-photo',
              label: tr('lookPicture'),
              disabled: picks.length > 1 || picks[0]?.replaced,
              press: choosePhoto
            }
          ]}
        />
      )}
    </>
  )
}
export function Fill() {
  const desk = useDesk()
  const { picks, popped } = desk
  const even = sameLayers(picks)
  const list = even ? markedOf(picks) : []
  return (
    <>
      {!even && picks.some((x) => layersOf(x).length) && (
        <small className="note">{tr('lookLayersDiffer')}</small>
      )}
      {list.map(({ mark, it: layer }, i) => {
        const gradient = readGradient(layer.image)
        const photo = /^url/.test(layer.image)
        const name = photo
          ? picks[0].photo?.kind === 'background' && list.findIndex((x) => /^url/.test(x.it.image)) === i
            ? picks[0].photo.name
            : tr('lookPicture')
          : gradient
            ? tr(gradientWords[gradient.kind])
            : tr('lookGradient')
        return (
          <div className="paint layer" key={mark} data-off={layer.off} data-id={'look-layer-' + i}>
            <button
              type="button"
              className="field pickLayer"
              disabled={!gradient || layer.off}
              data-id={'lookLayer-' + i}
              data-changed={isChanged(picks, ['background-image'])}
              aria-expanded={popped === 'layer-' + mark}
              title={name}
              onClick={(e) =>
                popped === 'layer-' + mark
                  ? desk.open(undefined)
                  : edit(desk, mark, e.currentTarget.getBoundingClientRect().top)
              }
            >
              <span className="grip still">
                <PaintBucket />
              </span>
              {photo ? (
                <Image />
              ) : (
                <i className="swatch" style={{ background: gradient ? layer.image : undefined }} />
              )}
              <span className="clip">{name}</span>
            </button>
            <Icon
              id={'lookLayerHide-' + i}
              title={tr(layer.off ? 'lookShowIt' : 'lookHideIt')}
              on={layer.off}
              press={() =>
                put(
                  picks,
                  list.map((x) => (x.mark === mark ? { mark, it: { ...x.it, off: !x.it.off } } : x))
                )
              }
            >
              {layer.off ? <EyeOff /> : <Eye />}
            </Icon>
            <Icon
              id={'lookLayerDrop-' + i}
              title={tr('lookTakeAway')}
              press={() =>
                put(
                  picks,
                  list.filter((x) => x.mark !== mark)
                )
              }
            >
              <Minus />
            </Icon>
          </div>
        )
      })}
      {picks.some(hasGround) && (
        <Paint
          name="ground"
          label={tr('lookGround')}
          icon={<PaintBucket />}
          keys={[ground]}
          read={groundOf}
          write={(_, color) => grounded(color)}
          off={picks.every(hidden)}
          hide={() =>
            change(
              picks,
              (x) => ({ [ground]: hidden(x) ? x.kept.ground : 'rgba(0, 0, 0, 0)' }),
              undefined,
              (x) => ({ ground: hidden(x) ? '' : (x.values[ground] ?? ''), clear: '' })
            )
          }
          remove={() =>
            change(
              picks,
              () => none.styles,
              undefined,
              () => none.kept
            )
          }
          above={(close) => <Turn close={close} />}
        />
      )}
      {picks.some((x) => x.text) && <Ink />}
    </>
  )
}
/** From one color into a gradient that begins with it. */
function Turn({ close }: { close: () => void }) {
  const desk = useDesk()
  const { picks } = desk
  function choose(kind: 'solid' | GradientKind) {
    if (kind === 'solid') return
    const color = toColor(groundOf(picks[0])) ?? { r: 217, g: 217, b: 217, a: 1 }
    const layer = layerOf(picks, { ...faded(color), kind })
    put(picks, [...markedOf(picks), layer], undefined, none)
    close()
    edit(desk, layer.mark, 40)
  }
  return (
    <div className="kinds">
      <KindOf value="solid" choose={choose} />
    </div>
  )
}
function Ink() {
  const { picks } = useDesk()
  const off = (x: Picked) => !!x.kept.ink && toColor(x.values.color)?.a === 0
  return (
    <Paint
      name="color"
      label={tr('lookColor')}
      icon={<Type />}
      keys={['color']}
      read={(x) => (off(x) ? x.kept.ink : x.values.color)}
      write={(_, color) => ({ styles: { color }, kept: { ink: '' } })}
      off={picks.every(off)}
      hide={() =>
        change(
          picks,
          (x) => ({ color: off(x) ? x.kept.ink : 'rgba(0, 0, 0, 0)' }),
          undefined,
          (x) => ({ ink: off(x) ? '' : (x.values.color ?? '') })
        )
      }
    />
  )
}
