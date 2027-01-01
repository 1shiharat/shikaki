import { useState } from 'react'

/** Text that was begun and not saved. It waits here while another page is open. */
const begun = new Map<string, string>()
export function useBegun(key: string) {
  const [text, set] = useState(() => begun.get(key))
  return [
    text,
    (value?: string) => {
      if (value === undefined) begun.delete(key)
      else begun.set(key, value)
      set(value)
    }
  ] as const
}
