import { Angle, Blend, Contrast, Maximize } from 'lucide-react'
import { shared } from '../../../core/looks/number'
import type { Picked } from '../../../core/looks/edits'
import { worthOf } from '../../../core/looks/units'
import { amount, round } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { change, useDesk } from './bridge'
import { Icon, NumberField, Row, Select } from './fields'

const corners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
const keys = corners.map((x) => `border-${x}-radius` as const)
const words = ['cornerTopLeft', 'cornerTopRight', 'cornerBottomLeft', 'cornerBottomRight']
/** Round corners can have two numbers. The first one is what people mean. */
const radius = (value: string | undefined) => amount((value ?? '').split(' ')[0])
const unitFor = (value: string | undefined) => (/^[^ ]*%/.test(value ?? '') ? '%' : 'px')
export const evenCorners = (x: Picked) => shared(keys.map((key) => x.values[key])) !== undefined
const modes = {
  normal: 'blendNormal',
  multiply: 'blendMultiply',
  screen: 'blendScreen',
  overlay: 'blendOverlay',
  darken: 'blendDarken',
  lighten: 'blendLighten',
  'color-dodge': 'blendColorDodge',
  'color-burn': 'blendColorBurn',
  'hard-light': 'blendHardLight',
  'soft-light': 'blendSoftLight',
  difference: 'blendDifference',
  exclusion: 'blendExclusion',
  hue: 'blendHue',
  saturation: 'blendSaturation',
  color: 'blendColor',
  luminosity: 'blendLuminosity'
}

/** One corner of a box. */
const Corner = ({ turn = 0 }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    style={{ rotate: turn + 'deg' }}
  >
    <path d="M4 20v-5A11 11 0 0 1 15 4h5" />
  </svg>
)
export const CornersApart = ({ on, set }: { on: boolean; set: (on: boolean) => void }) => (
  <Icon id="lookCorners" title={tr('cornersApart')} on={on} press={() => set(!on)}>
    <Maximize />
  </Icon>
)
export function Appearance({ apart }: { apart: boolean }) {
  const { picks, state } = useDesk()
  return (
    <>
      <Row>
        <NumberField
          name="rotate"
          label={tr('lookTurn')}
          icon={<Angle />}
          unit="°"
          range={[-360, 360]}
          read={(x) => (x.values.rotate === 'none' ? 0 : amount(x.values.rotate))}
          write={(_, n) => ({ rotate: n ? n + 'deg' : 'none' })}
        />
        <NumberField
          name="opacity"
          label={tr('lookOpacity')}
          icon={<Contrast />}
          unit="%"
          range={[0, 100]}
          read={(x) => round(Number(x.values.opacity ?? 1) * 100, 100)}
          write={(_, n) => ({ opacity: String(round(n / 100, 10000)) })}
        />
      </Row>
      {apart ? (
        <div className="cells">
          {keys.map((key, i) => (
            <NumberField
              key={key}
              name={key}
              label={tr(words[i])}
              icon={<Corner turn={[0, 90, -90, 180][i]} />}
              range={[0, 9999]}
              units={['px', '%']}
              read={(x) => radius(x.values[key])}
              unitOf={(x) => unitFor(x.values[key])}
              worth={(x, unit) => worthOf(x, key, unit, state.view)}
              write={(_, n, unit) => ({ [key]: n + unit })}
            />
          ))}
        </div>
      ) : (
        <NumberField
          name="border-radius"
          label={tr('lookCorner')}
          icon={<Corner />}
          range={[0, 9999]}
          units={['px', '%']}
          read={(x) => (evenCorners(x) ? radius(x.values[keys[0]]) : undefined)}
          start={(x) => radius(x.values[keys[0]]) ?? 0}
          empty={tr('mixed')}
          unitOf={(x) => unitFor(x.values[keys[0]])}
          worth={(x, unit) => worthOf(x, keys[0], unit, state.view)}
          write={(_, n, unit) => Object.fromEntries(keys.map((key) => [key, n + unit]))}
        />
      )}
      <Select
        name="blend"
        label={tr('lookBlend')}
        icon={<Blend />}
        value={shared(picks.map((x) => x.values['mix-blend-mode']))}
        changed={picks.some((x) => x.was['mix-blend-mode'] !== undefined)}
        options={Object.entries(modes).map(([mode, word]) => [mode, tr(word)])}
        choose={(mode) => change(picks, () => ({ 'mix-blend-mode': mode }))}
      />
    </>
  )
}
