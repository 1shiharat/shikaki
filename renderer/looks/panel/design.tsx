import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { tr } from '../../i18n'
import { change, useDesk } from './bridge'
import { Appearance, CornersApart, evenCorners } from './appearance'
import { Effects, EffectTools, hasEffects } from './effects'
import { Icon, isChanged, Section } from './fields'
import { Fill, FillTools } from './fill'
import { evenPadding, hasMargin, Layout, LayoutTools } from './layout'
import { Photo } from './photo'
import { Place } from './place'
import { Scale } from './scale'
import { Ratio, Size } from './size'
import { hasStroke, Stroke, StrokeTools } from './stroke'
import { Type, typeKeys } from './type'

/** Everything that can be changed about what is picked, in the order people know it. */
export function Design({
  folded,
  fold,
  ratio,
  setRatio
}: {
  folded: readonly string[]
  fold: (name: string) => void
  ratio: boolean
  setRatio: (on: boolean) => void
}) {
  const { picks, paper } = useDesk()
  const which = picks.map((x) => x.id).join()
  // What was opened by hand counts for what is picked. Something else begins with what it needs.
  const [opened, setOpened] = useState<{ which: string; [name: string]: string | boolean }>({ which })
  const own = opened.which === which ? opened : { which }
  const wants = (name: string, usual: boolean) => (own[name] as boolean | undefined) ?? usual
  const set = (name: string) => (on: boolean) => setOpened({ ...own, [name]: on })
  const corners = wants('corners', picks.length === 1 && !evenCorners(picks[0]))
  const sides = wants('sides', picks.length === 1 && !evenPadding(picks[0]))
  const margin = wants('margin', picks.some(hasMargin))
  const shots = wants('shots', false)
  const part = (name: string, word: string) => ({
    name,
    title: tr(word),
    folded: folded.includes(name),
    fold: () => fold(name)
  })
  const onPage = paper === undefined
  const photo = picks.length > 0 && picks.every((x) => x.photo)
  return (
    <>
      {onPage && (
        <Section {...part('place', 'lookPlace')}>
          <Place />
        </Section>
      )}
      <Section {...part('size', 'lookSizes')} tools={<Ratio on={ratio} set={setRatio} />}>
        <Size ratio={ratio} />
      </Section>
      <Section
        {...part('appearance', 'lookAppearance')}
        tools={<CornersApart on={corners} set={set('corners')} />}
      >
        <Appearance apart={corners} />
      </Section>
      {(photo || shots) && (
        <Section {...part('photo', 'lookPicture')}>
          <Photo open={shots} setOpen={set('shots')} />
        </Section>
      )}
      {onPage && (
        <Section {...part('scale', 'lookScale')}>
          <Scale />
        </Section>
      )}
      <Section
        {...part('layout', 'lookLayout')}
        tools={<LayoutTools margin={margin} setMargin={set('margin')} />}
      >
        <Layout margin={margin} apart={sides} setApart={set('sides')} />
      </Section>
      {picks.some((x) => x.text) && (
        <Section
          {...part('type', 'lookType')}
          tools={
            <Icon
              id="lookTypeBack"
              title={tr('lookTypeBack')}
              disabled={!isChanged(picks, typeKeys)}
              press={() => change(picks, () => Object.fromEntries(typeKeys.map((key) => [key, ''])))}
            >
              <RotateCcw />
            </Icon>
          }
        >
          <Type />
        </Section>
      )}
      <Section {...part('fill', 'lookFills')} tools={<FillTools choosePhoto={() => set('shots')(true)} />}>
        <Fill />
      </Section>
      <Section {...part('stroke', 'lookEdge')} tools={<StrokeTools />}>
        {picks.some(hasStroke) && <Stroke />}
      </Section>
      <Section {...part('effects', 'lookEffects')} tools={<EffectTools />}>
        {picks.some(hasEffects) && <Effects />}
      </Section>
    </>
  )
}
