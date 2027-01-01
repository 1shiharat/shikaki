import { useRef, useState } from 'react'
import { ArrowUp, FolderLock } from 'lucide-react'
import type { PhoneList } from '../shared/phone'
import { tr } from '../renderer/i18n'
import { Modal } from '../renderer/shell/modal'
import { ask } from './bridge'
import { useFolders } from './folders'
import { sayWhy } from './say'

type Props = {
  list: PhoneList
  /** The folder of the conversation one comes from. */
  near?: number
  close: () => void
  begun: (sid: number) => void
}
export function Start({ list, near, close, begun }: Props) {
  const folders = useFolders(list)
  const [folder, setFolder] = useState(() => (folders.some((p) => p.id === near) ? near : folders[0]?.id))
  const [text, setText] = useState(() => sessionStorage.getItem('draft:new') ?? '')
  const [sending, setSending] = useState(false)
  const key = useRef('')
  function write(value: string) {
    key.current = ''
    setText(value)
    sessionStorage.setItem('draft:new', value)
  }
  async function send() {
    if (sending || !folder || !text.trim()) return
    setSending(true)
    try {
      const sid = await ask('create', {
        project: folder,
        body: text,
        key: (key.current ||= crypto.randomUUID())
      })
      sessionStorage.removeItem('draft:new')
      begun(sid)
    } catch (e) {
      sayWhy(e, true)
      setSending(false)
    }
  }
  return (
    <Modal title={tr('new')} id="start" busy={sending} close={close}>
      {folders.length ? (
        <div className="phoneStart">
          <label>
            <span>{tr('phoneFolder')}</span>
            <select value={folder} onChange={(e) => setFolder(Number(e.target.value))}>
              {folders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <textarea
            rows={4}
            aria-label={tr('ask')}
            placeholder={tr('ask')}
            value={text}
            onChange={(e) => write(e.target.value)}
          />
          <button className="primary" data-id="begin" disabled={!text.trim() || sending} onClick={send}>
            {sending ? <i className="spinner" /> : <ArrowUp />}
            {tr('send')}
          </button>
        </div>
      ) : (
        <p className="phoneNote">
          <FolderLock />
          {tr('phoneNoFolder')}
        </p>
      )}
    </Modal>
  )
}
