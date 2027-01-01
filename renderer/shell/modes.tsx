import { useRef } from 'react'
import { Code2, MessageSquare, Sparkles } from 'lucide-react'
import { tr } from '../i18n'
import { modes, type Mode } from './useShell'

const icons = { chat: MessageSquare, inbox: Sparkles, development: Code2 }
export function ModeSwitch({ mode, change }: { mode: Mode; change: (mode: Mode) => void }) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  return (
    <div
      className="modeSwitch"
      role="radiogroup"
      aria-label={tr('screenMode')}
      style={{ '--at': modes.indexOf(mode) } as React.CSSProperties}
    >
      {modes.map((key, i) => {
        const Icon = icons[key]
        return (
          <button
            type="button"
            data-mode={key}
            key={key}
            ref={(el) => {
              buttons.current[i] = el
            }}
            role="radio"
            aria-checked={mode === key}
            tabIndex={mode === key ? 0 : -1}
            onClick={() => change(key)}
            onKeyDown={(e) => {
              const next = {
                ArrowRight: i + 1,
                ArrowDown: i + 1,
                ArrowLeft: i - 1,
                ArrowUp: i - 1,
                Home: 0,
                End: modes.length - 1
              }[e.key]
              if (next === undefined) return
              e.preventDefault()
              const at = (next + modes.length) % modes.length
              buttons.current[at]?.focus()
              change(modes[at])
            }}
          >
            <Icon />
            <span className="clip">{tr(key)}</span>
          </button>
        )
      })}
    </div>
  )
}
