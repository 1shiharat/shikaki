import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  ArrowDown,
  ArrowRight,
  Bold,
  ChevronDown,
  ChevronUp,
  Contrast,
  FoldHorizontal,
  Image,
  Italic,
  Pencil,
  Pipette,
  Redo2,
  RotateCcw,
  Scan,
  StretchHorizontal,
  Trash2,
  Type,
  Underline,
  Undo2,
  WrapText
} from 'lucide-react'
import { linesOf, type Edit, type LookCommand, type Looked, type StyleKey } from '../../core/looks/edits'
import { hexOf, solid } from '../../core/looks/values'
import { tr } from '../i18n'
import { keyLabel } from '../shell/tooltip'
import { BoxField, Choice, ColorField, newRun, NumberField } from './fields'

const shadows = {
  none: 'none',
  soft: 'rgba(0, 0, 0, 0.12) 0px 1px 3px 0px',
  middle: 'rgba(0, 0, 0, 0.14) 0px 6px 16px -2px',
  far: 'rgba(0, 0, 0, 0.2) 0px 20px 48px -8px'
}
const tabs = ['text', 'space', 'fill', 'row', 'picture'] as const
type Part = (typeof tabs)[number] | 'changes'
const partNames = {
  text: 'lookText',
  space: 'lookSpace',
  fill: 'lookFill',
  row: 'lookRow',
  picture: 'lookPicture'
} as const

/** Everything that can be changed about what was picked, in a strip below the page so that its width stays. */
export function LookDock({
  looked,
  send,
  over,
  pictures,
  lead,
  children
}: {
  looked: Looked
  send: (command: LookCommand) => void
  /** The page went away. What was changed can still be read and passed on. */
  over?: boolean
  /** Finds another picture in the project. */
  pictures?: ReactNode
  /** Shown while nothing is picked. */
  lead: string
  children?: ReactNode
}) {
  const { picks, values, changed, edits } = looked
  const [pick] = picks
  const [part, setPart] = useState<Part>('text')
  const [color, setColor] = useState<StyleKey>()
  const run = useRef(0)
  const possible = tabs.filter((x) => (x === 'row' ? pick?.row : x === 'picture' ? pick?.picture : true))
  const shown = part === 'changes' ? (edits.length ? part : 'text') : possible.includes(part) ? part : 'text'
  useEffect(() => {
    setColor(undefined)
    if (pick?.picture) setPart('picture')
    else if (pick && part === 'changes') setPart('text')
  }, [pick?.id])
  useEffect(() => {
    if (over) setPart('changes')
  }, [over])
  const on = picks.map((x) => x.id)
  const dock = useRef<HTMLDivElement>(null)
  // What was still being typed is for the ones that were picked until now.
  useEffect(() => {
    const field = document.activeElement
    if (field instanceof HTMLInputElement && dock.current?.contains(field)) field.blur()
  }, [on.join()])
  const locked = !pick || pick.fixed === false || looked.before || !!over
  const set = (styles: Looked['values'], run?: number) => send({ do: 'style', set: styles, on, run })
  const has = (key: StyleKey) => changed.includes(key)
  const number = (
    key: StyleKey,
    label: string,
    more: Partial<React.ComponentProps<typeof NumberField>> = {}
  ) => (
    <NumberField
      name={key}
      label={label}
      value={values[key]}
      changed={has(key)}
      disabled={locked}
      set={(value, run) => set({ [key]: value }, run)}
      {...more}
    />
  )
  const paint = (key: StyleKey, label: string) => (
    <ColorField
      name={key}
      label={label}
      value={values[key]}
      changed={has(key)}
      open={color === key}
      disabled={locked}
      toggle={() => {
        run.current = newRun()
        setColor(color === key ? undefined : key)
      }}
      set={(value) => set({ [key]: value })}
    />
  )
  const weight = Number(values['font-weight'])
  const shadow = Object.entries(shadows).find(([, x]) => x === values['box-shadow'])?.[0] ?? 'own'
  const down = values['flex-direction']?.startsWith('column')
  return (
    <div
      ref={dock}
      className="lookDock"
      role="region"
      aria-label={tr('looks')}
      onKeyDown={(e) => {
        if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.nativeEvent.isComposing) return
        if (e.target instanceof HTMLTextAreaElement) return
        e.preventDefault()
        e.stopPropagation()
        send({ do: e.shiftKey ? 'redo' : 'undo' })
      }}
    >
      <div className="lookHead">
        {pick ? (
          <>
            <button
              className="iconButton"
              title={tr('lookOuter')}
              data-id="lookUp"
              disabled={!pick.up || over}
              onClick={() => send({ do: 'up' })}
            >
              <ChevronUp />
            </button>
            <button
              className="iconButton"
              title={tr('lookInner')}
              data-id="lookDown"
              disabled={!pick.down || over}
              onClick={() => send({ do: 'down' })}
            >
              <ChevronDown />
            </button>
            <code className="clip" title={pick.name}>
              {picks.length > 1
                ? tr('lookMany').replace('{n}', () => String(picks.length))
                : pick.name.split(' > ').at(-1)}
            </code>
            <small className="clip grow">{picks.length === 1 && pick.words}</small>
          </>
        ) : (
          <small className="clip grow lookLead">{over ? tr('lookOver') : lead}</small>
        )}
        {pick?.text && picks.length === 1 && (
          <button
            className="iconButton"
            title={tr('lookWrite')}
            data-id="lookWrite"
            disabled={locked}
            onClick={() => send({ do: 'write' })}
          >
            <Pencil />
          </button>
        )}
        {pick && (
          <>
            <button
              className="iconButton"
              title={tr('lookReset')}
              data-id="lookReset"
              disabled={locked || !edits.some((x) => picks.some((p) => p.id === x.id))}
              onClick={() => send({ do: 'reset' })}
            >
              <RotateCcw />
            </button>
            <button
              className="iconButton"
              title={tr('lookRemove')}
              data-id="lookRemove"
              disabled={locked}
              onClick={() => send({ do: 'remove' })}
            >
              <Trash2 />
            </button>
          </>
        )}
        <i className="lookRule" />
        <button
          className="iconButton"
          title={tr('undoStep')}
          data-keys={keyLabel('z')}
          data-id="lookUndo"
          disabled={!looked.undo || over}
          onClick={() => send({ do: 'undo' })}
        >
          <Undo2 />
        </button>
        <button
          className="iconButton"
          title={tr('redoStep')}
          data-keys={keyLabel('z', true)}
          data-id="lookRedo"
          disabled={!looked.redo || over}
          onClick={() => send({ do: 'redo' })}
        >
          <Redo2 />
        </button>
        <button
          className="iconButton"
          title={tr('lookBefore')}
          data-id="lookBefore"
          aria-pressed={looked.before}
          disabled={!edits.length || over}
          onClick={() => send({ do: 'before', on: !looked.before })}
        >
          <Contrast />
        </button>
      </div>
      <div className="lookBody" data-idle={!pick && shown !== 'changes'}>
        <div className="lookTabs" role="tablist" aria-label={tr('looks')}>
          {possible.map((x) => (
            <button
              key={x}
              role="tab"
              data-id={'lookTab-' + x}
              aria-selected={shown === x}
              disabled={over}
              onClick={() => {
                setColor(undefined)
                setPart(x)
              }}
            >
              {tr(partNames[x])}
            </button>
          ))}
          <button
            role="tab"
            data-id="lookTab-changes"
            aria-selected={shown === 'changes'}
            disabled={!edits.length}
            onClick={() => setPart('changes')}
          >
            {tr('lookChanges')}
            <b key={edits.length} className="tabular">
              {edits.length || ''}
            </b>
          </button>
        </div>
        {pick?.fixed === false && <p className="lookNote">{tr('lookNotInFile')}</p>}
        <div className="lookFields" key={shown} data-part={shown}>
          {shown === 'text' && (
            <>
              {number('font-size', tr('lookSize'), { icon: <Type />, min: 1 })}
              <label className="lookSelect" title={tr('lookWeight')} data-changed={has('font-weight')}>
                <Bold />
                <select
                  aria-label={tr('lookWeight')}
                  data-id="look-font-weight"
                  disabled={locked}
                  value={weight || ''}
                  onChange={(e) => set({ 'font-weight': e.target.value })}
                >
                  {!weight && <option value="">{tr('mixed')}</option>}
                  {[...new Set([300, 400, 500, 600, 700, 800, 900, ...(weight ? [weight] : [])])]
                    .sort((a, b) => a - b)
                    .map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                </select>
              </label>
              {paint('color', tr('lookColor'))}
              <Choice
                label={tr('lookAlign')}
                disabled={locked}
                value={values['text-align']?.replace('start', 'left').replace('end', 'right')}
                options={[
                  { value: 'left', label: tr('alignLeft'), icon: <AlignLeft /> },
                  { value: 'center', label: tr('alignCenter'), icon: <AlignCenter /> },
                  { value: 'right', label: tr('alignRight'), icon: <AlignRight /> },
                  { value: 'justify', label: tr('alignBoth'), icon: <AlignJustify /> }
                ]}
                set={(value) => set({ 'text-align': value })}
              />
              <div className="segments lookChoice">
                <button
                  title={tr('lookItalic')}
                  data-id="look-italic"
                  aria-pressed={values['font-style'] === 'italic'}
                  disabled={locked}
                  onClick={() =>
                    set({ 'font-style': values['font-style'] === 'italic' ? 'normal' : 'italic' })
                  }
                >
                  <Italic />
                </button>
                <button
                  title={tr('lookUnderline')}
                  data-id="look-underline"
                  aria-pressed={!!values['text-decoration-line']?.includes('underline')}
                  disabled={locked}
                  onClick={() =>
                    set({
                      'text-decoration-line': values['text-decoration-line']?.includes('underline')
                        ? 'none'
                        : 'underline'
                    })
                  }
                >
                  <Underline />
                </button>
              </div>
              {number('line-height', tr('lookLine'), { min: 0 })}
              {number('letter-spacing', tr('lookTracking'), { by: 0.1 })}
            </>
          )}
          {shown === 'space' && (
            <>
              {number('width', tr('lookWidth'), { min: 0 })}
              {number('height', tr('lookHeight'), { min: 0 })}
              <BoxField box="padding" looked={looked} disabled={locked} set={set} />
              <BoxField box="margin" looked={looked} disabled={locked} set={set} />
            </>
          )}
          {shown === 'fill' && (
            <>
              <span className="lookPair">
                <small>{tr('lookGround')}</small>
                {paint('background-color', tr('lookGround'))}
              </span>
              <span className="lookPair">
                <small>{tr('lookEdge')}</small>
                {number('border-width', tr('lookEdgeWidth'), {
                  icon: '―',
                  min: 0,
                  set: (value, run) =>
                    set(
                      {
                        'border-width': value,
                        ...(values['border-style'] === 'none' && { 'border-style': 'solid' })
                      },
                      run
                    )
                })}
                {paint('border-color', tr('lookEdgeColor'))}
              </span>
              {number('border-radius', tr('lookCorner'), { icon: <Scan />, min: 0 })}
              {number('opacity', tr('lookOpacity'), { icon: '%', unit: '', scale: 100, min: 0 })}
              <label className="lookSelect" title={tr('lookShadow')} data-changed={has('box-shadow')}>
                <small>{tr('lookShadow')}</small>
                <select
                  aria-label={tr('lookShadow')}
                  data-id="look-shadow"
                  disabled={locked}
                  value={shadow}
                  onChange={(e) =>
                    set({ 'box-shadow': shadows[e.target.value as keyof typeof shadows] ?? 'none' })
                  }
                >
                  {shadow === 'own' && <option value="own">{tr('lookOwn')}</option>}
                  <option value="none">{tr('shadowNone')}</option>
                  <option value="soft">{tr('shadowSoft')}</option>
                  <option value="middle">{tr('shadowMiddle')}</option>
                  <option value="far">{tr('shadowFar')}</option>
                </select>
              </label>
            </>
          )}
          {shown === 'row' && (
            <>
              <Choice
                label={tr('lookDirection')}
                disabled={locked}
                value={down ? 'column' : 'row'}
                options={[
                  { value: 'row', label: tr('rowAcross'), icon: <ArrowRight /> },
                  { value: 'column', label: tr('rowDown'), icon: <ArrowDown /> }
                ]}
                set={(value) => set({ 'flex-direction': value })}
              />
              <Choice
                label={tr('lookAlong')}
                disabled={locked}
                value={values['justify-content']
                  ?.replace('normal', 'flex-start')
                  .replace(/^start$/, 'flex-start')}
                options={[
                  { value: 'flex-start', label: tr('rowStart'), icon: <AlignLeft /> },
                  { value: 'center', label: tr('alignCenter'), icon: <AlignCenter /> },
                  { value: 'flex-end', label: tr('rowEnd'), icon: <AlignRight /> },
                  { value: 'space-between', label: tr('rowBetween'), icon: <FoldHorizontal /> }
                ]}
                set={(value) => set({ 'justify-content': value })}
              />
              <Choice
                label={tr('lookAcross')}
                disabled={locked}
                value={values['align-items']?.replace('normal', 'stretch').replace(/^start$/, 'flex-start')}
                options={[
                  { value: 'flex-start', label: tr('rowStart'), icon: <AlignStartHorizontal /> },
                  { value: 'center', label: tr('alignCenter'), icon: <AlignCenterHorizontal /> },
                  { value: 'flex-end', label: tr('rowEnd'), icon: <AlignEndHorizontal /> },
                  { value: 'stretch', label: tr('rowStretch'), icon: <StretchHorizontal /> }
                ]}
                set={(value) => set({ 'align-items': value })}
              />
              <div className="segments lookChoice">
                <button
                  title={tr('rowWrap')}
                  data-id="look-wrap"
                  aria-pressed={values['flex-wrap'] === 'wrap'}
                  disabled={locked}
                  onClick={() => set({ 'flex-wrap': values['flex-wrap'] === 'wrap' ? 'nowrap' : 'wrap' })}
                >
                  <WrapText />
                </button>
              </div>
              <NumberField
                name="gap"
                label={tr('lookGap')}
                value={
                  values['row-gap'] === values['column-gap']
                    ? values['row-gap']?.replace('normal', '0px')
                    : undefined
                }
                min={0}
                changed={has('row-gap') || has('column-gap')}
                disabled={locked}
                set={(value, run) => set({ 'row-gap': value, 'column-gap': value }, run)}
              />
            </>
          )}
          {shown === 'picture' && (
            <>
              <Choice
                label={tr('lookFit')}
                disabled={locked}
                value={values['object-fit']}
                options={[
                  { value: 'fill', label: tr('fitFill'), icon: tr('fitFill') },
                  { value: 'cover', label: tr('fitCover'), icon: tr('fitCover') },
                  { value: 'contain', label: tr('fitContain'), icon: tr('fitContain') }
                ]}
                set={(value) => set({ 'object-fit': value })}
              />
              {pictures ?? <small>{tr('lookNoPictures')}</small>}
            </>
          )}
          {shown === 'changes' && <Changed {...{ edits, over }} pick={(id) => send({ do: 'pick', id })} />}
        </div>
        {color && shown !== 'changes' && (
          <div className="lookPalette" role="group" aria-label={tr('lookPalette')}>
            {looked.colors.map((x) => (
              <button
                key={x}
                className="lookSwatch"
                title={x}
                aria-label={x}
                aria-pressed={hexOf(values[color] ?? '') === x}
                style={{ '--color': x } as React.CSSProperties}
                onClick={() => set({ [color]: x }, run.current)}
              />
            ))}
            {color !== 'color' && (
              <button
                className="lookSwatch"
                title={tr('lookClear')}
                aria-label={tr('lookClear')}
                style={{ '--color': 'transparent' } as React.CSSProperties}
                onClick={() => set({ [color]: 'transparent' }, run.current)}
              />
            )}
            <label className="lookOther" title={tr('lookOther')}>
              <Pipette />
              <input
                type="color"
                aria-label={tr('lookOther')}
                value={solid(values[color] ?? '')}
                onChange={(e) => set({ [color]: e.target.value }, run.current)}
              />
            </label>
          </div>
        )}
      </div>
      {children}
    </div>
  )
}
function Changed({ edits, over, pick }: { edits: Edit[]; over?: boolean; pick: (id: number) => void }) {
  const short = (text: string) => {
    const line = text.replace(/\s+/g, ' ').trim()
    return line.length > 60 ? line.slice(0, 60) + '…' : line
  }
  return (
    <ul className="lookList">
      {edits.map((x) => (
        <li key={x.id}>
          <button disabled={over} title={x.name} onClick={() => pick(x.id)}>
            <code className="clip">{x.name.split(' > ').at(-1)}</code>
            <span className="clip">
              {x.gone ? (
                tr('lookGone')
              ) : (
                <>
                  {x.texts.map((t, i) => (
                    <span key={i}>
                      <s>{short(t.from)}</s> {short(t.to)}
                    </span>
                  ))}
                  {x.picture && (
                    <span>
                      <Image /> {x.picture.to}
                    </span>
                  )}
                  {linesOf(x).map((line) => (
                    <span key={line.name}>
                      {line.name === 'translate' ? tr('lookPlace') : line.name}{' '}
                      <s>{short(hexOf(line.from))}</s> {short(hexOf(line.to))}
                    </span>
                  ))}
                </>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
