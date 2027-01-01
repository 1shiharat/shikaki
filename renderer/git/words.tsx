import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { Payload, Reply } from '../../shared/ipc'
import type { Run } from '../../shared/model'
import { locale } from '../i18n'

export type About = Payload<'gitWords'>['about']
type Without<T> = T extends unknown ? Omit<T, 'language'> : never
export const tongue = () => new Intl.DisplayNames(['en'], { type: 'language' }).of(locale) ?? 'English'

/** Has the AI put something into words. It only starts when pressed, and nothing is sent anywhere else. */
export function AskWords({
  sid,
  run,
  about,
  title,
  label,
  disabled,
  done
}: {
  sid: number
  run: Run
  about: () => Without<About>
  title: string
  label?: string
  disabled?: boolean
  done: (words: Reply<'gitWords'>) => void
}) {
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  return (
    <button
      type="button"
      className={label ? 'quietButton askWords' : 'iconButton askWords'}
      data-id="askWords"
      title={title}
      aria-busy={busy}
      disabled={disabled || busy}
      onClick={async () => {
        setBusy(true)
        try {
          const words = await run('gitWords', { sid, about: { ...about(), language: tongue() } as About })
          if (words && alive.current) done(words)
        } finally {
          if (alive.current) setBusy(false)
        }
      }}
    >
      {busy ? <i className="spinner" /> : <Sparkles />}
      {label}
    </button>
  )
}
