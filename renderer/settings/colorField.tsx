import { useEffect, useState } from 'react'
import { Pipette } from 'lucide-react'
import { tr } from '../i18n'

export function ColorField({
  label,
  value,
  onChange,
  hidden
}: {
  label: string
  value: string
  onChange: (value: string) => void
  hidden?: boolean
}) {
  const [draft, edit] = useState<string>()
  useEffect(() => edit(undefined), [value])
  const hex = draft?.trim().replace(/^#/, '') ?? ''
  const valid = /^[a-f\d]{6}$/i.test(hex)
  function apply() {
    if (!valid) return
    edit(undefined)
    onChange('#' + hex.toLowerCase())
  }
  return (
    <div hidden={hidden} className="colorField">
      <span>{label}</span>
      <div>
        <label style={{ background: value }}>
          <Pipette aria-hidden="true" />
          <input
            type="color"
            value={value}
            aria-label={label}
            title={label}
            onChange={(e) => {
              edit(undefined)
              onChange(e.target.value)
            }}
          />
        </label>
        <input
          type="text"
          value={draft ?? value.toUpperCase()}
          spellCheck={false}
          aria-label={label + ' HEX'}
          placeholder="#336699"
          aria-invalid={draft !== undefined && !valid}
          onChange={(e) => edit(e.target.value)}
          onBlur={apply}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && draft !== undefined) {
              e.preventDefault()
              edit(undefined)
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              apply()
            }
          }}
        />
      </div>
      {draft !== undefined && !valid && (
        <small role="alert">
          {tr('invalid')} · {'#336699'}
        </small>
      )}
    </div>
  )
}
