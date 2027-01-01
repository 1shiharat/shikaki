import { useState, useSyncExternalStore } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { systemKey } from '../../shared/presence'
import type { Preferences } from '../../shared/theme'
import { tr } from '../i18n'
import { Group, Row } from './parts'
import { quickTaken, watchQuick } from '../shell/usePresence'
import { shortcuts } from './preferences'

const tabActs = [
  'tabLast',
  'tabBack',
  'tabForward',
  'tabNextSame',
  'tabPreviousSame',
  'tabNextTerminal',
  'tabPreviousTerminal'
]
const mac = navigator.platform.startsWith('Mac')
const groups = {
  keysWork: ['new', 'search', 'palette', 'schedule', 'settings', 'voice', 'providers'],
  keysPanes: ['files', 'git', 'terminal', 'ownScreen', 'preview', 'tree', ...tabActs],
  keysView: ['sidebar', 'resize', 'back', 'forward', 'list', 'previousTree', 'nextTree', 'zoomIn', 'zoomOut']
}
export function Keys({ opt, save }: { opt: Preferences; save: (value: Preferences) => void }) {
  const [collision, setCollision] = useState<{ key: string; with: string }>()
  const names = Object.keys(opt.keys).filter((key) => key !== 'voice' || mac)
  const placed = Object.values(groups).flat()
  const sections = {
    ...groups,
    keysWork: [...groups.keysWork, ...names.filter((key) => !placed.includes(key))]
  }
  const changed = names.some((key) => opt.keys[key] !== (shortcuts[key as keyof typeof shortcuts] ?? ''))
  const own = Object.entries(sections).map(([title, keys], i) => (
    <Group
      key={title}
      title={tr(title)}
      action={
        i === 0 && (
          <button
            className="quietButton"
            data-id="resetKeys"
            disabled={!changed}
            onClick={() => {
              save({ ...opt, keys: shortcuts })
              setCollision(undefined)
            }}
          >
            <RotateCcw />
            {tr('reset')}
          </button>
        )
      }
    >
      {keys
        .filter((key) => names.includes(key))
        .map((key) => (
          <Row
            key={key}
            control
            label={tr(key)}
            help={
              collision?.key === key ? (
                <span role="alert" className="warnText">
                  {tr('conflict')} · {tr(collision.with)}
                </span>
              ) : undefined
            }
          >
            <span className="keyField" data-empty={!opt.keys[key]}>
              <kbd>{mac ? '⌘' : 'Ctrl'}</kbd>
              <input
                className="key"
                data-key={key}
                aria-label={tr(key)}
                value={opt.keys[key].toUpperCase()}
                placeholder="–"
                maxLength={2}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  const value = e.target.value.trim().slice(-1).toLowerCase()
                  const used = names.find((x) => x !== key && value && opt.keys[x] === value)
                  setCollision(used ? { key, with: used } : undefined)
                  if (!used) save({ ...opt, keys: { ...opt.keys, [key]: value } })
                }}
              />
            </span>
          </Row>
        ))}
    </Group>
  ))
  return (
    <>
      {own}
      <QuickKey key="quick" value={opt.quick ?? ''} save={(quick) => save({ ...opt, quick })} />
    </>
  )
}
const signs: Record<string, string> = mac
  ? { CommandOrControl: '⌘', Super: '⌘', Control: '⌃', Alt: '⌥', Shift: '⇧' }
  : { CommandOrControl: 'Ctrl', Super: 'Win' }
const marks: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Backquote: '`',
  Minus: '-',
  Equal: '='
}
/** The pressed keys in the words of the system, whatever letters the keyboard shows for them. */
function pressedKeys(e: React.KeyboardEvent) {
  const code = e.code
  const name =
    /^(?:Key|Digit)(.)$/.exec(code)?.[1] ?? (/^(?:F\d{1,2}|Space)$/.test(code) ? code : marks[code])
  if (!name) return
  const held = [
    (mac ? e.metaKey : e.ctrlKey) && 'CommandOrControl',
    mac ? e.ctrlKey && 'Control' : e.metaKey && 'Super',
    e.altKey && 'Alt',
    e.shiftKey && 'Shift'
  ].filter(Boolean)
  return [...held, name].join('+')
}
function QuickKey({ value, save }: { value: string; save: (value: string) => void }) {
  const [listening, listen] = useState(false)
  const [weak, setWeak] = useState(false)
  const taken = useSyncExternalStore(watchQuick, quickTaken)
  const trouble = weak ? 'quickWeak' : taken && value ? 'quickTaken' : ''
  return (
    <Group title={tr('anywhere')} id="quickKeys">
      <Row
        control
        label={tr('quickOpen')}
        help={
          trouble ? (
            <span role="alert" className="warnText">
              {tr(trouble)}
            </span>
          ) : (
            tr('quickHelp')
          )
        }
      >
        <span className="keyField">
          <button
            className="keyRecord"
            data-id="quickKey"
            data-on={listening}
            onClick={() => {
              setWeak(false)
              listen(!listening)
            }}
            onBlur={() => {
              setWeak(false)
              listen(false)
            }}
            onKeyDown={(e) => {
              if (!listening) return
              e.preventDefault()
              e.stopPropagation()
              if (e.key === 'Escape') return listen(false)
              const keys = pressedKeys(e)
              if (!keys) return
              const fits = systemKey.safeParse(keys).success && keys.includes('+')
              setWeak(!fits)
              if (!fits) return
              listen(false)
              save(keys)
            }}
          >
            {listening
              ? tr('quickPress')
              : value
                ? value.split('+').map((x) => <kbd key={x}>{signs[x] ?? x}</kbd>)
                : tr('quickSet')}
          </button>
          {value && (
            <button
              className="iconButton"
              data-id="dropQuickKey"
              title={tr('dropMark')}
              onClick={() => save('')}
            >
              <X />
            </button>
          )}
        </span>
      </Row>
    </Group>
  )
}
