import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { writers } from '../../../shared/integrations/inbox'
import type { Reader } from '../../../shared/integrations/mcp'
import type { Run, Snapshot } from '../../../shared/model'
import { providerName, tr } from '../../i18n'
import { AiChip } from '../../sessions/modelBar'

const choices = [1, 5, 15, 30, 60, 240, 1440]
/** How often it is read, in words. */
export const everyText = (minutes: number) =>
  minutes % 1440 === 0
    ? tr('feedDaily')
    : minutes % 60 === 0
      ? tr('feedHours').replace('{n}', String(minutes / 60))
      : tr('feedMinutes').replace('{n}', String(minutes))
export function EveryPick({ value, change }: { value: number; change: (minutes: number) => void }) {
  return (
    <label className="field">
      {tr('feedEvery')}
      <select name="every" value={value} onChange={(e) => change(Number(e.target.value))}>
        {[...new Set([...choices, value])]
          .sort((a, b) => a - b)
          .map((x) => (
            <option key={x} value={x}>
              {everyText(x)}
            </option>
          ))}
      </select>
    </label>
  )
}
/** The reply is only words. An AI can find the items in it, once the person agrees that the text goes there. */
export function WordsReader({
  words,
  snapshot,
  run,
  providers,
  reader,
  setReader,
  busy,
  read
}: {
  words: string
  snapshot: Snapshot
  run: Run
  providers: () => void
  reader?: Reader
  setReader: (reader: Reader) => void
  busy: boolean
  read: (reader: Reader) => void
}) {
  const fit = (x: string) => Object.hasOwn(writers, x) || Object.hasOwn(snapshot.apis, x)
  const first = snapshot.ready.find((x) => Object.hasOwn(writers, x))
  const [usual] = useState<Reader | undefined>(first ? { provider: first, model: '', effort: '' } : undefined)
  const chosen = reader ?? usual
  return (
    <section className="feedPart" data-part="words">
      <h3>{tr('feedReply')}</h3>
      <pre className="replyWords">{words.slice(0, 4000)}</pre>
      <p>{tr('feedWordsOnly')}</p>
      <div className="cardActions">
        <AiChip
          {...{ snapshot, run, fit }}
          value={chosen}
          manageAccounts={providers}
          connect={providers}
          choose={setReader}
        />
        <small className="grow">
          {chosen && tr('feedGoesTo').replace('{name}', () => providerName(chosen.provider))}
        </small>
        <button
          type="button"
          className="primary"
          data-id="readWords"
          disabled={!chosen || busy}
          onClick={() => {
            if (!chosen) return
            setReader(chosen)
            read(chosen)
          }}
        >
          {busy ? <i className="spinner" /> : <Sparkles />}
          {tr('feedLetRead')}
        </button>
      </div>
    </section>
  )
}
