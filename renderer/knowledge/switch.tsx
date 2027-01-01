import { useState } from 'react'

/** Moves the moment it is pressed, and goes back if the change was refused. */
export function Switch({
  on,
  label,
  title,
  change
}: {
  on: boolean
  label: string
  title?: string
  change: (on: boolean) => Promise<unknown>
}) {
  const [asked, ask] = useState<boolean>()
  return (
    <input
      type="checkbox"
      role="switch"
      aria-label={label}
      title={title}
      checked={asked ?? on}
      onChange={(e) => {
        const next = e.target.checked
        ask(next)
        // Only the last press decides when the kept state is shown again.
        void change(next).finally(() => ask((now) => (now === next ? undefined : now)))
      }}
    />
  )
}
