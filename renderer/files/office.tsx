import { useMemo, useState } from 'react'
import { ExternalLink, FileText, FileWarning } from 'lucide-react'
import { sheetParts, slideParts, wordParts } from '../../core/text/parts'
import type { Table } from '../../core/text/csv'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import type { Document } from './documents'
import { Grid } from './grid'
import { openOutside } from './outside'

const troubles: Record<string, string> = {
  Locked: 'readLocked',
  Unsupported: 'officeOld',
  'Too large': 'officeLarge'
}
/** The words of a document of another program, in the order and the parts they stand in there. */
export function OfficeView({
  doc,
  run,
  annotate
}: {
  doc: Document
  run: Run
  annotate: (text: string) => void
}) {
  const { sid, file, body } = doc
  const kind = /\.x/i.test(file) ? 'sheets' : /\.p/i.test(file) ? 'slides' : 'words'
  const outside = (
    <button data-id="officeOutside" onClick={() => void openOutside(run, sid, file)}>
      <ExternalLink />
      {tr('openUsual')}
    </button>
  )
  if (doc.trouble || doc.state === 'empty')
    return (
      <div className="paneEmpty" role="status">
        <FileWarning />
        <p>{tr(doc.trouble ? (troubles[doc.trouble] ?? 'readFailed') : 'officeEmpty')}</p>
        {outside}
      </div>
    )
  return (
    <div className="officePane" data-kind={kind}>
      {doc.state === 'partial' && (
        <div className="paneNote" role="status">
          {tr('sourceCut')}
        </div>
      )}
      {kind === 'sheets' ? (
        <Sheets {...{ file, body, annotate }} />
      ) : (
        <div className="officeScroll">
          {kind === 'slides' ? <Slides body={body} /> : <Words body={body} />}
        </div>
      )}
      <div className="officeFoot">
        <FileText />
        <small className="clip grow">{tr('officeNote')}</small>
        {outside}
      </div>
    </div>
  )
}
function Rows({ rows }: { rows: string[][] }) {
  return (
    <div className="tableBox">
      <table>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((x, j) => (
                <td key={j}>{x}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function Words({ body }: { body: string }) {
  const parts = useMemo(() => wordParts(body), [body])
  return (
    <article className="prose officeWords">
      {parts.map((x, i) => {
        if (x.kind === 'table') return <Rows key={i} rows={x.rows} />
        if (x.kind === 'text') return <p key={i}>{x.text}</p>
        const Tag = (['h3', 'h4', 'h5', 'h6'] as const)[Math.min(3, x.level - 1)]
        return (
          <Tag key={i} data-level={x.level}>
            {x.text}
          </Tag>
        )
      })}
    </article>
  )
}
function Slides({ body }: { body: string }) {
  const parts = useMemo(() => slideParts(body), [body])
  return (
    <ol className="officeSlides">
      {parts.map((x) => (
        <li key={x.number}>
          <small>{x.number}</small>
          {x.title ? <b>{x.title}</b> : <i>{tr('slideBare')}</i>}
          {x.lines.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </li>
      ))}
    </ol>
  )
}
function Sheets({ file, body, annotate }: { file: string; body: string; annotate: (text: string) => void }) {
  const sheets = useMemo(
    () =>
      sheetParts(body).map(({ name, rows }) => {
        const table: Table = {
          bom: false,
          delimiter: '\t',
          rows: rows.map((x) => ({ cells: x.map((value) => ({ value, raw: value })), end: '\n' })),
          width: Math.max(1, ...rows.map((x) => x.length))
        }
        return { name, table }
      }),
    [body]
  )
  const [at, go] = useState(0)
  const now = Math.min(at, sheets.length - 1)
  const sheet = sheets[now]
  if (!sheet) return null
  return (
    <>
      <Grid
        key={now + '\n' + sheet.name}
        table={sheet.table}
        name={`${file} · ${sheet.name}`}
        annotate={annotate}
      />
      <div className="sheetTabs" role="tablist" aria-label={tr('sheetsOf')}>
        {sheets.map((x, i) => (
          <button
            key={i}
            role="tab"
            aria-selected={i === now}
            tabIndex={i === now ? 0 : -1}
            onClick={() => go(i)}
            onKeyDown={(e) => {
              const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
              if (!by) return
              e.preventDefault()
              const to = (now + by + sheets.length) % sheets.length
              go(to)
              ;(e.currentTarget.parentElement!.children[to] as HTMLElement).focus()
            }}
          >
            {x.name}
          </button>
        ))}
      </div>
    </>
  )
}
