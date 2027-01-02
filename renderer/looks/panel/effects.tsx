import { Eye, EyeOff, Minus, Plus, SquareSquare, Sun } from 'lucide-react'
import type { Kept, Picked, Styles } from '../../../core/looks/edits'
import {
  readBlur,
  readShadows,
  sayShadow,
  usualShadow,
  writeBlur,
  writeShadows,
  type Shadow
} from '../../../core/looks/paints'
import { tr } from '../../i18n'
import { change, useDesk } from './bridge'
import { Paint } from './color'
import { Icon, NumberField, Row, Select } from './fields'
import { marks } from './marks'

const blurs = { layer: 'filter', behind: 'backdrop-filter' } as const
type Blur = keyof typeof blurs
type Kind = 'drop' | 'inner' | Blur
const kinds: [Kind, string][] = [
  ['drop', 'effectDrop'],
  ['inner', 'effectInner'],
  ['layer', 'effectLayer'],
  ['behind', 'effectBehind']
]
const shadowsOf = (x: Picked) => readShadows(x.values['box-shadow'], x.kept.shadows)
const shadows = (list: Shadow[]): { styles: Styles; kept: Kept } => ({
  styles: { 'box-shadow': writeShadows(list) },
  kept: { shadows: list.some((x) => x.off) ? JSON.stringify(list) : '' }
})
const book = (picks: Picked[]) => marks('shadows:' + picks.map((x) => x.id).join(), sayShadow)
/** The shadows all of them have, each with its mark. */
const markedOf = (picks: Picked[]) => book(picks).of(shadowsOf(picks[0]) ?? [])
const blurOf = (x: Picked, kind: Blur) => {
  const { blur, rest } = readBlur(x.values[blurs[kind]])
  const kept = x.kept[kind]
  return { blur: blur ?? (kept ? Number(kept) : undefined), off: blur === undefined && !!kept, rest }
}
const blurred = (x: Picked, kind: Blur, blur: number | undefined): Styles => ({
  [blurs[kind]]: writeBlur(blur, blurOf(x, kind).rest)
})
const even = (picks: Picked[]) =>
  picks.every((x) => JSON.stringify(shadowsOf(x)) === JSON.stringify(shadowsOf(picks[0])))

export function EffectTools() {
  const { picks } = useDesk()
  return (
    <Icon
      id="lookEffectAdd"
      title={tr('lookEffectAdd')}
      disabled={!even(picks) || !shadowsOf(picks[0])}
      press={() => {
        const own = book(picks)
        const next = shadows(own.put([...markedOf(picks), own.mark(usualShadow)]))
        change(
          picks,
          () => next.styles,
          undefined,
          () => next.kept
        )
      }}
    >
      <Plus />
    </Icon>
  )
}
export const hasEffects = (x: Picked) =>
  shadowsOf(x)?.length !== 0 ||
  blurOf(x, 'layer').blur !== undefined ||
  blurOf(x, 'behind').blur !== undefined
export function Effects() {
  const { picks } = useDesk()
  if (!even(picks)) return <small className="note">{tr('lookEffectsDiffer')}</small>
  const list = shadowsOf(picks[0]) && markedOf(picks)
  const own = book(picks)
  /** From one kind into another, as far as it has a place there. */
  function turn(from: Kind, mark: number, to: Kind) {
    if (from === to) return
    const flat = from === 'drop' || from === 'inner'
    const old = flat ? list?.find((x) => x.mark === mark) : undefined
    const radius = old?.it.blur ?? blurOf(picks[0], from as Blur).blur ?? 4
    const inner = to === 'inner'
    // What stays hidden is written down together with the others.
    const next = !list
      ? undefined
      : to !== 'drop' && to !== 'inner'
        ? list.filter((x) => x !== old)
        : old
          ? list.map((x) => (x === old ? { ...x, it: { ...x.it, inner } } : x))
          : [...list, own.mark({ ...usualShadow, blur: radius, inner })]
    const all = next && shadows(own.put(next))
    change(
      picks,
      (x) => ({
        ...(!flat && blurred(x, from, undefined)),
        ...all?.styles,
        ...((to === 'layer' || to === 'behind') && blurred(x, to, radius))
      }),
      undefined,
      () => ({
        ...all?.kept,
        ...(!flat && { [from]: '' }),
        ...((to === 'layer' || to === 'behind') && { [to]: '' })
      })
    )
  }
  const head = (kind: Kind, index: number, off: boolean, hide: () => void, remove: () => void, mark = 0) => (
    <div className="paint layer" data-off={off}>
      <Select
        name={`effect-${kind}-${index}`}
        label={tr('lookEffectKind')}
        value={kind}
        changed={picks.some((x) =>
          kind === 'layer' || kind === 'behind'
            ? x.was[blurs[kind]] !== undefined
            : x.was['box-shadow'] !== undefined
        )}
        options={kinds
          .filter(([x]) => x === kind || !(x in blurs) || blurOf(picks[0], x as Blur).blur === undefined)
          .map(([x, word]) => [x, tr(word)])}
        choose={(to) => turn(kind, mark, to as Kind)}
      />
      <Icon
        id={`lookEffectHide-${kind}-${index}`}
        title={tr(off ? 'lookShowIt' : 'lookHideIt')}
        on={off}
        press={hide}
      >
        {off ? <EyeOff /> : <Eye />}
      </Icon>
      <Icon id={`lookEffectDrop-${kind}-${index}`} title={tr('lookTakeAway')} press={remove}>
        <Minus />
      </Icon>
    </div>
  )
  return (
    <>
      {!list && <small className="note">{tr('lookEffectsOther')}</small>}
      {list?.map(({ mark, it: shadow }, i) => {
        /** Says what it is now, and not what it was when a window for it opened. */
        const one = (x: Picked) => own.of(shadowsOf(x) ?? []).find((y) => y.mark === mark)?.it
        const changed = (x: Picked, to: (old: Shadow) => Shadow | undefined) =>
          shadows(
            own.put(
              own.of(shadowsOf(x) ?? []).flatMap((y) => {
                const it = y.mark === mark ? to(y.it) : y.it
                return it ? { mark: y.mark, it } : []
              })
            )
          )
        const put = (to: (old: Shadow) => Shadow | undefined, run?: number) => {
          const next = changed(picks[0], to)
          change(
            picks,
            () => next.styles,
            run,
            () => next.kept
          )
        }
        const part = (key: 'x' | 'y' | 'blur' | 'spread', icon: React.ReactNode, word: string) => (
          <NumberField
            name={`shadow-${key}-${i}`}
            label={tr(word)}
            icon={icon}
            range={[key === 'blur' ? 0 : -1000, 1000]}
            read={(x) => one(x)?.[key]}
            write={() => ({ 'box-shadow': '' })}
            apply={(_, [n], run) => put((x) => ({ ...x, [key]: n }), run)}
          />
        )
        return (
          <div className="effect" key={mark} data-off={shadow.off}>
            {head(
              shadow.inner ? 'inner' : 'drop',
              i,
              !!shadow.off,
              () => put((x) => ({ ...x, off: !x.off })),
              () => put(() => undefined),
              mark
            )}
            <div className="cells">
              {part('x', 'X', 'lookShadowX')}
              {part('y', 'Y', 'lookShadowY')}
              {part('blur', <Sun />, 'lookShadowBlur')}
              {part('spread', <SquareSquare />, 'lookShadowSpread')}
            </div>
            <Paint
              name={`shadow-${i}`}
              mark={mark}
              label={tr('lookShadowColor')}
              keys={['box-shadow']}
              read={(x) => one(x)?.color}
              write={(x, color) => changed(x, (old) => ({ ...old, color }))}
            />
          </div>
        )
      })}
      {(['layer', 'behind'] as const).map((kind) => {
        const all = picks.map((x) => blurOf(x, kind))
        if (all.every((x) => x.blur === undefined)) return null
        const off = all.every((x) => x.off)
        return (
          <div className="effect" key={kind} data-off={off}>
            {head(
              kind,
              0,
              off,
              () =>
                change(
                  picks,
                  (x) => blurred(x, kind, off ? blurOf(x, kind).blur : undefined),
                  undefined,
                  (x) => ({ [kind]: off ? '' : String(blurOf(x, kind).blur ?? '') })
                ),
              () =>
                change(
                  picks,
                  (x) => blurred(x, kind, undefined),
                  undefined,
                  () => ({ [kind]: '' })
                )
            )}
            <Row>
              <NumberField
                name={'blur-' + kind}
                label={tr('lookShadowBlur')}
                icon={<Sun />}
                range={[0, 250]}
                read={(x) => blurOf(x, kind).blur}
                write={(x, n) => blurred(x, kind, n)}
              />
            </Row>
          </div>
        )
      })}
    </>
  )
}
