import { useLayoutEffect, useRef, useState } from 'react'
import { Boxes, FileText, Save, TriangleAlert } from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { Modal } from '../shell/modal'
import { isCanvas, keepAll } from '../canvas/store'
import { edits, saveDocument } from './documents'

/** Holds the window open while a file has unsaved text, and offers to save all of it at once. */
export function QuitGuard({ run, threads }: { run: Run; threads: Snapshot['threads'] }) {
  const approved = useRef(false)
  const [busy, wait] = useState(false)
  const [pending, list] = useState<ReturnType<typeof edits>>()
  const [failed, fail] = useState('')
  useLayoutEffect(() => {
    window.onbeforeunload = () => {
      if (approved.current || sessionStorage.getItem('workspace')) return
      const changes = edits()
      if (!changes.length) return
      fail('')
      // A canvas is written by itself, only a moment later. That moment is all it needs.
      if (changes.every((x) => isCanvas(x.file) && x.looks))
        void keepAll().then(() => {
          const left = edits()
          if (left.length) list(left)
          else quit()
        })
      else list(changes)
      return false
    }
    return () => {
      window.onbeforeunload = null
    }
  }, [])
  function quit() {
    approved.current = true
    window.close()
  }
  async function saveAll() {
    wait(true)
    fail('')
    try {
      for (const doc of edits()) {
        if (await saveDocument(run, doc)) continue
        fail(doc.title || doc.file)
        break
      }
      const remaining = edits()
      list(remaining)
      if (!remaining.length) quit()
    } finally {
      wait(false)
    }
  }
  if (!pending) return null
  return (
    <Modal title={tr('unsaved')} close={() => list(undefined)} busy={busy} id="quitDialog">
      <div className="dialogForm">
        <ul className="plainFiles">
          {pending.map((doc) => (
            <li key={doc.sid + ':' + doc.file}>
              {doc.title ? <Boxes /> : <FileText />}
              <span className="clip" title={doc.title || doc.file}>
                {doc.title || doc.file}
              </span>
              <small className="clip">{threads.find((x) => x.id === doc.sid)?.title}</small>
            </li>
          ))}
        </ul>
        {failed && (
          <div className="notice" data-kind="error" role="alert">
            <TriangleAlert />
            <p>
              {tr('saveFailed')} · {failed}
            </p>
          </div>
        )}
        <footer className="modalFoot">
          <button className="quietButton" data-id="discardQuit" disabled={busy} onClick={quit}>
            {tr('quitDiscard')}
          </button>
          <span className="grow" />
          <button data-id="cancelQuit" disabled={busy} onClick={() => list(undefined)}>
            {tr('cancelChoice')}
          </button>
          <button className="primary" data-id="saveQuit" disabled={busy} onClick={saveAll}>
            {busy ? <i className="spinner" /> : <Save />}
            {tr('saveAll')}
          </button>
        </footer>
      </div>
    </Modal>
  )
}
