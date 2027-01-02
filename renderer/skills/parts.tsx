import { useState, type ReactNode } from 'react'
import {
  ChevronDown,
  FileQuestion,
  FileTerminal,
  KeyRound,
  Link,
  Plug,
  Settings2,
  ShieldCheck,
  TriangleAlert,
  Webhook,
  X,
  Zap
} from 'lucide-react'
import type { RunKind, RunPart } from '../../core/skills/runs'
import type { LeftOut } from '../../shared/skills'

import { counted, locale, tr } from '../i18n'
import { Counted } from '../git/counted'

const reasons = {
  private: 'leftPrivate',
  link: 'leftLink',
  name: 'leftName',
  large: 'leftLarge',
  unreadable: 'leftUnreadable'
} as const
/** The first lines of a list, and a button for the rest of it. Nothing ends without a word. */
export function Lines<T>({ list, most = 8, line }: { list: T[]; most?: number; line: (x: T) => ReactNode }) {
  const [all, showAll] = useState(false)
  const rest = list.length - most
  return (
    <>
      {(all ? list : list.slice(0, most)).map(line)}
      {!all && rest > 0 && (
        <li>
          <button type="button" className="textButton" data-id="restOfList" onClick={() => showAll(true)}>
            <ChevronDown />
            {counted('runMore', rest)}
          </button>
        </li>
      )}
    </>
  )
}
/** What did not come along, and why. Nothing is dropped without a word. */
export function LeftOutList({ list, close }: { list: LeftOut[]; close?: () => void }) {
  return (
    <div className="notice" role="status" data-id="skillLeft">
      <KeyRound />
      <div>
        <Counted name="skillLeftOut" n={list.length} />
        <ul className="skillLeft">
          <Lines
            list={list}
            line={(x) => (
              <li key={x.path}>
                <code>{x.path}</code> <small>{tr(reasons[x.why])}</small>
              </li>
            )}
          />
        </ul>
      </div>
      {close && (
        <button type="button" className="iconButton" title={tr('close')} onClick={close}>
          <X />
        </button>
      )}
    </div>
  )
}
const kinds: Record<RunKind, { Icon: typeof Zap; title: string; help: string }> = {
  hooks: { Icon: Webhook, title: 'runHooks', help: 'runHooksHelp' },
  inline: { Icon: Zap, title: 'runInline', help: 'runInlineHelp' },
  servers: { Icon: Plug, title: 'runServers', help: 'runServersHelp' },
  settings: { Icon: Settings2, title: 'runSettings', help: 'runSettingsHelp' },
  allowed: { Icon: ShieldCheck, title: 'runAllowed', help: 'runAllowedHelp' },
  unclear: { Icon: FileQuestion, title: 'runUnclear', help: 'runUnclearHelp' },
  program: { Icon: FileTerminal, title: 'runProgram', help: 'runProgramHelp' }
}
const few = 6
const short = { lines: 14, signs: 1200 }
/** The beginning of a long text, and how long it is. Nothing for one that is shown whole. */
function folded(text: string) {
  const lines = text.split('\n')
  if (lines.length <= short.lines && text.length <= short.signs) return
  return { text: lines.slice(0, short.lines).join('\n').slice(0, short.signs), lines: lines.length }
}
/**
 * Everything a skill could do on this computer, the things that happen by themselves first. What is long is
 * folded, and as long as something still is, that is said: nobody should agree to what they did not see.
 */
export function RunList({ runs }: { runs: RunPart[] }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const groups = (Object.keys(kinds) as RunKind[])
    .map((kind) => ({ kind, list: runs.filter((x) => x.kind === kind) }))
    .filter((x) => x.list.length)
  /** What could be unfolded: a group with many files, and every long text or list in it. */
  const folds = groups.flatMap(({ kind, list }) => [
    ...(list.length > few ? [kind as string] : []),
    ...list.flatMap((x, i) =>
      (x.items ? x.items.length > few || x.items.some((y) => folded(y)) : folded(x.text)) ? [kind + i] : []
    )
  ])
  const left = folds.filter((x) => !open.has(x))
  const show = (...keys: string[]) => setOpen(new Set([...open, ...keys]))
  const more = (key: string, text: string) => (
    <button type="button" className="textButton" data-id="runMore" onClick={() => show(key)}>
      <ChevronDown />
      {text}
    </button>
  )
  return (
    <div className="skillRunList">
      {left.length > 0 && (
        <p className="notice" role="status" data-id="runFolded">
          <TriangleAlert />
          <span>{counted('runFolded', left.length)}</span>
          <button type="button" data-id="runOpenAll" onClick={() => show(...folds)}>
            {tr('runOpenAll')}
          </button>
        </p>
      )}
      <ul className="skillRuns">
        {groups.map(({ kind, list }) => {
          const { Icon, title, help } = kinds[kind]
          const all = open.has(kind) || list.length <= few
          return (
            <li key={kind} data-kind={kind}>
              <Icon />
              <div>
                <b>
                  {tr(title)} <small>{list.length > 1 && list.length.toLocaleString(locale)}</small>
                </b>
                <small>{tr(help)}</small>
                <ul>
                  {(all ? list : list.slice(0, few)).map((x, i) => (
                    <li key={i}>
                      <code>{x.path}</code>
                      <Said part={x} open={open.has(kind + i)} more={(text) => more(kind + i, text)} />
                    </li>
                  ))}
                </ul>
                {!all && more(kind, counted('runMore', list.length - few))}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
/** The commands or tools one by one, or the text as it is written. */
function Said({ part, open, more }: { part: RunPart; open: boolean; more: (text: string) => ReactNode }) {
  const cut = (text: string) => (open ? undefined : folded(text))
  if (!part.items) {
    const beginning = cut(part.text)
    return (
      <>
        {part.text && <pre>{beginning ? beginning.text + ' …' : part.text}</pre>}
        {beginning && more(counted('runWhole', beginning.lines))}
      </>
    )
  }
  const list = open ? part.items : part.items.slice(0, few)
  const rest = part.items.length - list.length
  const long = list.some((x) => cut(x))
  return (
    <>
      <ol className="runItems">
        {list.map((x, i) => (
          <li key={i}>
            <pre>{cut(x) ? cut(x)!.text + ' …' : x}</pre>
          </li>
        ))}
      </ol>
      {rest > 0
        ? more(counted('runMore', rest))
        : long && more(counted('runWhole', part.text.split('\n').length))}
    </>
  )
}
/** A link beside words, for where something came from. */
export const Origin = ({ text }: { text: string }) => (
  <span className="skillOrigin clip" title={text}>
    <Link />
    <span className="clip">{text}</span>
  </span>
)
