import { Fragment, useState, type ReactNode } from 'react'
import { ArrowUpRight, CircleAlert, CornerUpLeft, Send } from 'lucide-react'
import { requestsOf } from '../../core/inbox/rooms'
import type { Entry } from '../../shared/integrations/inbox'
import { fmt, locale, tr } from '../i18n'
import { ago } from '../sidebar/state'
import { senderName } from './queue'

const address = (sender: string) => /<([^<>]+)>\s*$/u.exec(sender)?.[1]

/** Addresses become buttons. The text of a message is never treated as markup. */
function linked(text: string, open: (url: string) => void): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"'「」（）()、。]+)/u).map((part, i) =>
    i % 2 ? (
      <button key={i} className="mailLink" title={part} onClick={() => open(part)}>
        {part}
      </button>
    ) : (
      part
    )
  )
}
/** The message itself, with every sentence that asks for something marked. */
function Text({ entry, open }: { entry: Entry; open: (url: string) => void }) {
  const [whole, showWhole] = useState(false)
  const body = entry.body.trim()
  const long = body.length > 1600 || body.split('\n').length > 28
  const parts: ReactNode[] = []
  let done = 0
  for (const { sentence } of requestsOf(entry)) {
    const at = body.indexOf(sentence, done)
    if (at < 0) continue
    parts.push(
      <Fragment key={done}>{linked(body.slice(done, at), open)}</Fragment>,
      <mark key={'mark' + at} title={tr('quotedQuestion')}>
        {linked(sentence, open)}
      </mark>
    )
    done = at + sentence.length
  }
  return (
    <>
      <div className="mailText" data-short={long && !whole}>
        {parts}
        {linked(body.slice(done), open)}
      </div>
      {long && (
        <button className="quietButton" aria-expanded={whole} onClick={() => showWhole(!whole)}>
          {tr(whole ? 'showLess' : 'showAll')}
        </button>
      )}
    </>
  )
}
export function MailLetter({
  entry,
  source,
  current,
  heading,
  now,
  answer,
  open
}: {
  entry: Entry
  source?: string
  current: boolean
  heading: boolean
  now: number
  answer: () => void
  open: (url: string) => void
}) {
  const { receipt } = entry
  return (
    <article className="mailLetter" data-current={current} id={current ? 'selectedLetter' : undefined}>
      <header>
        <span className="avatar" aria-hidden="true">
          {Array.from(senderName(entry.sender))[0]?.toUpperCase() ?? '?'}
        </span>
        <span className="mailFrom">
          <b className="clip">{senderName(entry.sender)}</b>
          <small className="clip">{[address(entry.sender), source].filter(Boolean).join(' · ')}</small>
        </span>
        <span className="mailTools">
          {!current && !receipt && (
            <button className="iconButton" title={tr('answerThis')} onClick={answer}>
              <CornerUpLeft />
            </button>
          )}
          {entry.link && (
            <button className="iconButton" title={tr('source')} onClick={() => open(entry.link)}>
              <ArrowUpRight />
            </button>
          )}
        </span>
        <time title={fmt(entry.at)}>{ago(entry.at, now, locale)}</time>
      </header>
      {heading && <b className="mailHeading">{entry.subject}</b>}
      <Text entry={entry} open={open} />
      {receipt && (
        <p className="mailReceipt" data-state={receipt.status}>
          {receipt.status === 'sent' ? <Send /> : <CircleAlert />}
          {[
            tr(receipt.status === 'sent' ? (receipt.automatic ? 'autoReplied' : 'replied') : 'uncertain'),
            entry.recipient,
            fmt(receipt.at)
          ].join(' · ')}
        </p>
      )}
    </article>
  )
}
