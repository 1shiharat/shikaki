import { useEffect, useRef, useState } from 'react'
import { Pencil, Table2 } from 'lucide-react'
import { readTable, writeTable, type Table } from '../../core/text/csv'
import { tr } from '../i18n'
import { Grid } from './grid'

const farthest = 100
/** The text of a file as a table. Only what is changed is written anew; everything else stays letter by letter. */
export function TableView({
  file,
  body,
  write,
  leave,
  annotate
}: {
  file: string
  body: string
  write: (body: string) => void
  leave: () => void
  annotate: (text: string) => void
}) {
  // Kept as it is while it is changed here. Reading it anew could find other borders between the cells.
  const [held, hold] = useState(() => ({ body, table: readTable(body, file), round: 0 }))
  const past = useRef<Table[]>([])
  const future = useRef<Table[]>([])
  useEffect(() => {
    if (held.body === body) return
    past.current = []
    future.current = []
    hold({ body, table: readTable(body, file), round: held.round + 1 })
  }, [body])
  const { table } = held
  if (!table)
    return (
      <div className="paneEmpty" role="status">
        <Table2 />
        <p>{tr('tableBroken')}</p>
        <button data-id="tableSource" onClick={leave}>
          <Pencil />
          {tr('editSource')}
        </button>
      </div>
    )
  function show(next: Table) {
    const text = writeTable(next)
    hold((old) => ({ ...old, body: text, table: next }))
    write(text)
  }
  return (
    <Grid
      key={held.round}
      {...{ table, annotate }}
      name={file}
      change={(next) => {
        if (next === table) return
        past.current = [...past.current, table].slice(-farthest)
        future.current = []
        show(next)
      }}
      step={(direction) => {
        const [from, to] = direction === 'back' ? [past, future] : [future, past]
        const next = from.current.at(-1)
        if (!next) return
        from.current = from.current.slice(0, -1)
        to.current = [...to.current, table]
        show(next)
      }}
    />
  )
}
