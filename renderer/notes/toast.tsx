import { useEffect, useState } from 'react'

let show: (text: string) => void = () => undefined
export const toast = (text: string) => show(text)
/** One short message at a time, above the bar. */
export function Toast({ raised }: { raised: boolean }) {
  const [now, setNow] = useState<{ text: string; at: number }>()
  useEffect(() => {
    show = (text) => setNow({ text, at: Date.now() })
    return () => {
      show = () => undefined
    }
  }, [])
  useEffect(() => {
    if (!now) return
    // Long enough to be read.
    const timer = setTimeout(() => setNow(undefined), Math.min(8000, Math.max(1700, now.text.length * 90)))
    return () => clearTimeout(timer)
  }, [now])
  return (
    <div className="noteToast" role="status" data-raised={raised} data-on={!!now}>
      {now?.text}
    </div>
  )
}
