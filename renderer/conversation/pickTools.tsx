import { useState } from 'react'
import { CornerDownLeft, MessageSquarePlus, Quote, Send } from 'lucide-react'
import { tr } from '../i18n'

/** What can be done with chosen words, wherever they stand: quote them, say something about them, or have them done. */
export function PickTools({
  noting,
  setNoting,
  quote,
  keep,
  ask
}: {
  noting: boolean
  setNoting: (on: boolean) => void
  quote: () => void
  keep: (note: string) => void
  ask?: () => void
}) {
  const [note, setNote] = useState('')
  if (!noting)
    return (
      <>
        <button data-id="quotePicked" onClick={quote}>
          <Quote />
          {tr('quoteWords')}
        </button>
        <button data-id="remarkPicked" onClick={() => setNoting(true)}>
          <MessageSquarePlus />
          {tr('remark')}
        </button>
        {ask && (
          <button data-id="runPicked" title={tr('askThisHelp')} onClick={ask}>
            <Send />
            {tr('askThis')}
          </button>
        )}
      </>
    )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        keep(note)
      }}
    >
      <textarea
        autoFocus
        rows={1}
        maxLength={2000}
        value={note}
        placeholder={tr('remarkHint')}
        aria-label={tr('remark')}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          if (note.trim()) keep(note)
        }}
      />
      <button className="iconButton" data-id="keepRemark" title={tr('remarkKeep')} disabled={!note.trim()}>
        <CornerDownLeft />
      </button>
    </form>
  )
}
