import { useEffect, useState } from 'react'
import { Check, Download, RotateCcw, Upload } from 'lucide-react'
import type { Run } from '../../shared/model'
import {
  light,
  settings,
  themes,
  usualDim,
  usualSize,
  type Preferences,
  type TerminalLook
} from '../../shared/theme'
import { KeepSwitch } from '../files/terminalPast'
import { tr } from '../i18n'
import { ColorField } from './colorField'
import { Group, Row, Switch, useMatch } from './parts'

const isMac = navigator.platform.startsWith('Mac')
type Theme = Preferences['theme']
/** A small picture of the window, drawn with the theme it stands for. */
function Miniature({ theme }: { theme: Theme }) {
  return (
    <span className="mini" aria-hidden="true" style={{ background: theme.bg, borderColor: theme.rule }}>
      <span style={{ background: theme.panel, borderColor: theme.rule }}>
        <i style={{ background: theme.fg }} />
        <i style={{ background: theme.soft }} />
        <i style={{ background: theme.sub }} />
        <i style={{ background: theme.sub }} />
      </span>
      <span>
        <i style={{ background: theme.soft }} />
        <i style={{ background: theme.fg }} />
        <i style={{ background: theme.sub }} />
        <b style={{ borderColor: theme.rule }}>
          <i style={{ background: theme.accent }} />
        </b>
      </span>
    </span>
  )
}
const colorKeys = ['bg', 'fg', 'accent', 'panel', 'sub', 'soft', 'rule'] as const
const cursors = [
  ['block', 'cursorBlock'],
  ['bar', 'cursorBar'],
  ['underline', 'cursorUnderline']
] as const
const terminalKeys = ['background', 'foreground', 'cursor', 'green'] as const
/**
 * Puts one setting back to how it came. Its place is kept, so that nothing beside it moves.
 * It follows its control in the document, because the text of the row belongs to the first one.
 */
function Reset({ name, shown, run }: { name: string; shown: boolean; run: () => void }) {
  const label = tr('reset') + ' · ' + name
  return (
    <span className="resetPlace">
      {shown && (
        <button
          type="button"
          className="iconButton"
          data-id="resetOne"
          title={label}
          aria-label={label}
          onClick={(e) => {
            focusControl(e.currentTarget.closest('.setting'))
            run()
          }}
        >
          <RotateCcw />
        </button>
      )}
    </span>
  )
}
/** The button goes away with the press, so the keyboard moves on to what it has changed. */
const focusControl = (row?: Element | null) => row?.querySelector<HTMLElement>('input, select')?.focus()
export function Appearance({
  opt,
  save,
  run,
  language
}: {
  opt: Preferences
  save: (value: Preferences) => void
  run: Run
  language: React.ReactNode
}) {
  const match = useMatch()
  const { theme } = opt
  const terminal = opt.terminal ?? {}
  const dim = Math.round((terminal.dim ?? usualDim) * 100)
  const look = (part: TerminalLook) => save({ ...opt, terminal: { ...terminal, ...part } })
  const [keeps, setKeeps] = useState<boolean>()
  useEffect(() => void run('screens', {}).then((x) => setKeeps(x?.on)), [])
  const names = Object.keys(themes) as (keyof typeof themes)[]
  const same = (name: keyof typeof themes) =>
    !opt.system && colorKeys.every((key) => themes[name][key] === theme[key])
  const known = names.find(same)
  const use = (value: unknown) => {
    const next = settings.safeParse({ theme: value })
    if (next.success && next.data.theme) save({ ...opt, system: false, theme: next.data.theme })
  }
  // Choosing colors must not undo the type and spacing the person already set.
  const recolor = (name: keyof typeof themes) =>
    use({ ...themes[name], size: theme.size ?? 14, space: theme.space, font: theme.font })
  const set = (part: Partial<Theme>) => save({ ...opt, theme: { ...theme, ...part } })
  const { size, space, font } = light
  const changed = (theme.size ?? size) !== size || theme.space !== space || theme.font !== font
  return (
    <>
      <Group plain>
        <div
          className="themeGallery"
          role="radiogroup"
          aria-label={tr('theme')}
          hidden={!match(tr('theme'), tr('followSystem'), ...names.map(tr))}
        >
          <button
            className="themeCard"
            role="radio"
            data-theme="system"
            aria-checked={!!opt.system}
            onClick={() => save({ ...opt, system: true })}
          >
            <span className="miniPair">
              <Miniature theme={themes.light} />
              <Miniature theme={themes.dark} />
            </span>
            <span>
              {tr('followSystem')}
              {opt.system && <Check />}
            </span>
          </button>
          {names.map((name) => (
            <button
              key={name}
              className="themeCard"
              role="radio"
              data-theme={name}
              aria-checked={same(name)}
              onClick={() => recolor(name)}
            >
              <Miniature theme={themes[name]} />
              <span>
                {tr(name)}
                {same(name) && <Check />}
              </span>
            </button>
          ))}
        </div>
      </Group>
      <Group
        title={tr('readability')}
        id="readability"
        action={
          changed && (
            <button
              className="quietButton"
              data-id="resetReadability"
              onClick={(e) => {
                focusControl(e.currentTarget.closest('.group')?.querySelector('.setting:has([data-id=size])'))
                set({ size, space, font })
              }}
            >
              <RotateCcw />
              {tr('reset')}
            </button>
          )
        }
      >
        <Row label={tr('language')} control>
          {language}
        </Row>
        {(
          [
            ['size', 'sizeHelp', 12, 22, size],
            ['space', 'spaceHelp', 4, 28, space]
          ] as const
        ).map(([key, help, min, max, usual]) => (
          <Row key={key} label={tr(key)} help={tr(help)} control>
            <input
              type="range"
              data-id={key}
              min={min}
              max={max}
              value={theme[key] ?? usual}
              style={{ '--at': (((theme[key] ?? usual) - min) / (max - min)) * 100 + '%' }}
              aria-label={tr(key)}
              aria-description={tr(help)}
              onChange={(e) => set({ [key]: Number(e.target.value) })}
            />
            <output className="tabular">{theme[key] ?? usual}</output>
            <Reset name={tr(key)} shown={(theme[key] ?? usual) !== usual} run={() => set({ [key]: usual })} />
          </Row>
        ))}
        <Row label={tr('font')} control>
          <select value={theme.font} aria-label={tr('font')} onChange={(e) => set({ font: e.target.value })}>
            {[...new Set([theme.font, 'system-ui', 'sans-serif', 'serif', 'monospace'])].map((name) => (
              <option key={name} value={name}>
                {name === 'system-ui' ? tr('systemFont') : name}
              </option>
            ))}
          </select>
          <Reset name={tr('font')} shown={theme.font !== font} run={() => set({ font })} />
        </Row>
      </Group>
      <Group title={tr('behavior')}>
        <Switch
          label={tr('notify')}
          help={tr('notifyHelp')}
          checked={!!opt.notify}
          change={(notify) => save({ ...opt, notify })}
        />
        <Switch
          label={tr('nextWords')}
          help={tr('nextWordsHelp')}
          checked={!!opt.nextWords}
          change={(nextWords) => save({ ...opt, nextWords })}
        />
        <Switch
          label={tr(isMac ? 'trayMac' : 'tray')}
          help={tr('trayHelp')}
          checked={!!opt.tray}
          change={(tray) => save({ ...opt, tray })}
        />
        <Switch
          label={tr('awake')}
          help={tr('awakeHelp')}
          checked={!!opt.awake}
          change={(awake) => save({ ...opt, awake })}
        />
        <Switch
          id="reduce"
          label={tr('reduce')}
          help={tr('reduceHelp')}
          checked={!!opt.reduce}
          change={(reduce) => save({ ...opt, reduce })}
        />
      </Group>
      <Group title={tr('terminal')} id="terminalLook">
        <Row label={tr('termSize')} help={tr('termSizeHelp')} control>
          <input
            type="range"
            data-id="termSize"
            min={9}
            max={24}
            step={0.5}
            value={terminal.size ?? usualSize}
            style={{ '--at': (((terminal.size ?? usualSize) - 9) / 15) * 100 + '%' }}
            aria-label={tr('termSize')}
            aria-description={tr('termSizeHelp')}
            onChange={(e) => look({ size: Number(e.target.value) })}
          />
          <output className="tabular">{terminal.size ?? usualSize}</output>
          <Reset
            name={tr('termSize')}
            shown={(terminal.size ?? usualSize) !== usualSize}
            run={() => look({ size: usualSize })}
          />
        </Row>
        <Row label={tr('termDim')} help={tr('termDimHelp')} control>
          <input
            type="range"
            data-id="termDim"
            min={0}
            max={80}
            step={5}
            value={dim}
            style={{ '--at': (dim / 80) * 100 + '%' }}
            aria-label={tr('termDim')}
            aria-description={tr('termDimHelp')}
            onChange={(e) => look({ dim: Number(e.target.value) / 100 })}
          />
          <output className="tabular">{dim}%</output>
          <Reset
            name={tr('termDim')}
            shown={dim !== Math.round(usualDim * 100)}
            run={() => look({ dim: usualDim })}
          />
        </Row>
        <Row label={tr('cursor')} words={cursors.map((x) => tr(x[1])).join(' ')}>
          <span className="segments" role="radiogroup" aria-label={tr('cursor')}>
            {cursors.map(([shape, name]) => (
              <button
                key={shape}
                role="radio"
                data-cursor={shape}
                aria-checked={(terminal.cursor ?? 'block') === shape}
                onClick={() => look({ cursor: shape })}
              >
                <i className="cursorShape" data-shape={shape} aria-hidden="true">
                  $
                </i>
                {tr(name)}
              </button>
            ))}
          </span>
        </Row>
        <Switch
          id="termBlink"
          label={tr('termBlink')}
          checked={!!terminal.blink}
          change={(blink) => look({ blink })}
        />
        <Switch
          id="termNews"
          label={tr('termNews')}
          help={tr('termNewsHelp')}
          checked={terminal.tell !== false}
          change={(tell) => look({ tell })}
        />
        {keeps !== undefined && <KeepSwitch on={keeps} run={run} change={setKeeps} />}
      </Group>
      <Group
        title={tr('customColors')}
        help={tr(opt.system ? 'customColorsSystem' : 'customColorsHelp')}
        action={
          <div className="row">
            {!known && !opt.system && (
              <button className="quietButton" onClick={() => recolor('light')}>
                <RotateCcw />
                {tr('reset')}
              </button>
            )}
            <button
              className="quietButton"
              data-id="importTheme"
              onClick={async () => use(await run('importJson', { kind: 'theme' }))}
            >
              <Download />
              {tr('import')}
            </button>
            <button
              className="quietButton"
              data-id="exportTheme"
              onClick={() => run('exportTheme', { theme })}
            >
              <Upload />
              {tr('export')}
            </button>
          </div>
        }
      >
        <Row label={tr('screenColors')} words={colorKeys.map(tr).join(' ')} stack>
          <span className="colorGrid" inert={opt.system}>
            {colorKeys.map((key) => (
              <ColorField
                key={key}
                label={tr(key)}
                value={theme[key]}
                onChange={(value) => use({ ...theme, [key]: value })}
              />
            ))}
          </span>
        </Row>
        <Row label={tr('terminal')} words={tr('cursor')} stack>
          <span className="colorGrid" inert={opt.system}>
            {terminalKeys.map((key) => (
              <ColorField
                key={key}
                label={tr(key === 'background' ? 'bg' : key === 'foreground' ? 'fg' : key)}
                value={theme.terminal[key] || theme.accent}
                onChange={(value) => use({ ...theme, terminal: { ...theme.terminal, [key]: value } })}
              />
            ))}
          </span>
        </Row>
      </Group>
    </>
  )
}
