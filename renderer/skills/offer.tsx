import { useEffect, useState } from 'react'
import { Send as SendIcon } from 'lucide-react'
import type { Run } from '../../shared/model'
import type { Offer } from '../../shared/skills'
import { tr } from '../i18n'
import type { Send } from '../playbooks/editor'
import { LoadFailed } from '../shell/initialLoad'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { Lines } from './parts'
import { markWords, signs } from './tree'

const troubles = {
  large: 'skillOfferLarge',
  binary: 'skillOfferBinary',
  behind: 'skillOfferBehind',
  apart: 'skillOfferApart'
}
/** Shows what would be sent to the organization, and sends it when the person says so. */
export function OfferDialog({
  id,
  run,
  send,
  close
}: {
  id: string
  run: Run
  send: Send
  close: () => void
}) {
  const [offer, setOffer] = useState<Offer>()
  const [secrets, setSecrets] = useState<{ path: string; line: number }[]>()
  const [failed, fail] = useState(false)
  const [note, setNote] = useState('')
  const [busy, wait] = useState(false)
  const read = async (words: string) => {
    const reply = await run('skills', { do: 'offer', id, note: words })
    fail(!reply)
    setSecrets(reply?.secrets)
    setOffer(reply?.offer)
    return reply?.offer
  }
  useEffect(() => void read(''), [])
  async function go() {
    wait(true)
    // Somebody may have published one meanwhile. Nothing goes out that was not compared with the latest.
    const fresh = await send({ action: 'library' })
    // The words belong into the text, so it is made once more with them.
    const ready = fresh && (await read(note.trim()))
    const sent = ready && !ready.trouble && (await send({ action: 'propose', artifact: ready.artifact }))
    wait(false)
    if (!sent) return
    toast(tr('sentToReview'), { kind: 'done' })
    close()
  }
  return (
    <Modal
      title={tr('skillOffer').replace(/ ?(?:…|\.{3})$/, '')}
      close={close}
      busy={busy}
      wide
      id="skillOffer"
    >
      {failed ? (
        <div className="loadState">
          <LoadFailed retry={() => void read('')} />
        </div>
      ) : secrets ? (
        <div className="dialogForm">
          <p className="notice" data-kind="error" role="alert">
            {tr('skillOfferSecret')}
          </p>
          <ul className="skillLeft">
            <Lines
              list={secrets}
              line={(x) => (
                <li key={x.path}>
                  <code>
                    {x.path}:{x.line}
                  </code>
                </li>
              )}
            />
          </ul>
        </div>
      ) : !offer ? (
        <div className="loadState" role="status">
          <i className="spinner" />
        </div>
      ) : (
        <form
          className="dialogForm"
          onSubmit={(e) => {
            e.preventDefault()
            void go()
          }}
        >
          <p>
            {tr('skillOfferAs')
              .replace('{n}', String(offer.artifact.version))
              .replace('{name}', () => offer.artifact.name)}
          </p>
          {offer.trouble ? (
            <div className="notice" data-kind="error" role="alert">
              <div>
                {tr(troubles[offer.trouble])}
                {offer.paths.length > 0 && (
                  <ul className="skillLeft">
                    <Lines
                      list={offer.paths}
                      line={(x) => (
                        <li key={x}>
                          <code>{x}</code>
                        </li>
                      )}
                    />
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <label className="field">
              {tr('skillOfferNote')}
              <textarea
                autoFocus
                rows={3}
                name="offerNote"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          )}
          {offer.changes.length > 0 ? (
            <ul className="offerChanges">
              <Lines
                list={offer.changes}
                most={40}
                line={(x) => (
                  <li key={x.path} data-mark={x.kind}>
                    <i className="changeMark">{signs[x.kind]}</i>
                    <span className="clip">{x.path}</span>
                    <small>{tr(markWords[x.kind])}</small>
                  </li>
                )}
              />
            </ul>
          ) : (
            <p className="skillHint">{tr('skillOfferNone')}</p>
          )}
          <footer className="modalFoot">
            <span className="grow" />
            <button type="button" onClick={close} disabled={busy}>
              {tr('cancelChoice')}
            </button>
            <button
              className="primary"
              data-id="sendOffer"
              disabled={busy || !!offer.trouble || !offer.changes.length}
            >
              {busy ? <i className="spinner" /> : <SendIcon />}
              {tr('propose')}
            </button>
          </footer>
        </form>
      )}
    </Modal>
  )
}
