import { FileText, MessageSquareQuote, X } from 'lucide-react'
import { linesOf } from '../../core/text/remarks'
import { tr } from '../i18n'
import { changeRemarks, placeOf, useRemarks } from './remarks'

/** What will go with the next message. Each one can be put in other words, looked up or taken back here. */
export function RemarkList({
  sid,
  jump,
  openFile,
  done
}: {
  sid: number
  jump: (message: number) => void
  openFile: (file: string, line?: number) => void
  done: () => void
}) {
  const list = useRemarks(sid)
  if (!list.length) return null
  return (
    <ul className="remarkList" aria-label={tr('remarks')}>
      {list.map((x) => (
        <li key={x.id} data-remark={x.id}>
          <button
            className="iconButton"
            data-id="remarkGo"
            title={tr('remarkGo')}
            onClick={() => {
              if (x.file) return openFile(x.file, x.from)
              const at = placeOf(sid, x)?.startContainer.parentElement
              if (at) at.scrollIntoView({ block: 'center' })
              else jump(x.message)
            }}
          >
            {x.file ? <FileText /> : <MessageSquareQuote />}
          </button>
          <span className="remarkWhat">
            {x.file && (
              <code className="remarkAt" title={x.file + linesOf(x)}>
                {x.file.split('/').pop() + linesOf(x)}
              </code>
            )}
            <q className="clip" title={x.quote}>
              {x.quote}
            </q>
          </span>
          <input
            value={x.note}
            maxLength={2000}
            aria-label={tr('remark') + ': ' + x.quote.slice(0, 80)}
            placeholder={tr('remarkHint')}
            onChange={(e) => {
              const note = e.target.value
              changeRemarks(sid, (old) => old.map((y) => (y.id === x.id ? { ...y, note } : y)))
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault()
              done()
            }}
          />
          <button
            className="iconButton"
            data-id="remarkDrop"
            title={tr('dropMark')}
            onClick={() => {
              changeRemarks(sid, (old) => old.filter((y) => y.id !== x.id))
              done()
            }}
          >
            <X />
          </button>
        </li>
      ))}
    </ul>
  )
}
