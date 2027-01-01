import { useState, useEffect } from 'react'
import { ArrowUpCircle, CircleCheck, Download, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react'
import type { UpdateState, UpdateAction } from '../../shared/updates'
import { tr, fmt } from '../i18n'
import { verify } from '../shell/controls'
import { Group, Row, Switch } from './parts'
import { hasUnsavedDocuments } from '../files/documents'
import { hasScheduleDraft } from '../sessions/chatSchedule'
const fingerprintLabel = 'Ed25519 · SHA-256'
const { call, listen } = window.shikaki
const request = (action: UpdateAction) => call('update', action)
function useUpdates() {
  const [state, set] = useState<UpdateState | null>()
  useEffect(() => {
    let stale = false
    const off = listen((...[key, value]) => {
      if (key === 'update') {
        stale = true
        set(value)
      }
    })
    void request({ action: 'status' })
      .then((next) => {
        if (!stale) set(next)
      })
      .catch(() => {
        if (!stale) set(null)
      })
    return () => {
      stale = true
      off()
    }
  }, [])
  return state
}
export function UpdateBadge({ open, hidden }: { open: () => void; hidden: boolean }) {
  const state = useUpdates()
  if (
    hidden ||
    !state ||
    (!['ready', 'available'].includes(state.phase) &&
      !(state.phase === 'failed' && (state.auto || state.error === 'updateInstallError')))
  )
    return null
  return (
    <button className="updateBadge" onClick={open}>
      <ArrowUpCircle />
      <span className="clip" role="status">
        {tr(state.phase === 'ready' ? 'updateReady' : 'update')} {state.version}
      </span>
    </button>
  )
}
const errors = {
  updateNetwork: 'updateNetwork',
  updateInvalid: 'updateInvalid',
  updateStorage: 'updateStorage',
  updateConfigError: 'updateConfigError',
  updateInstallError: 'updateInstallError'
}
export function UpdatePanel({
  legacy,
  clearLegacy,
  busy
}: {
  legacy?: string
  clearLegacy: () => void
  busy: boolean
}) {
  const state = useUpdates()
  const [url, edit] = useState<string>()
  const [invalid, mark] = useState(false)
  if (state === null) return <p role="alert">{tr('failed')}</p>
  if (!state) return <p>{tr('loading')}</p>
  const { phase, current, version, fingerprint, canReplace } = state
  const locked = ['checking', 'downloading', 'installing'].includes(phase)
  const value = url ?? (state.url || legacy || '')
  const blocked = hasUnsavedDocuments() || hasScheduleDraft()
  const submit = async (action: UpdateAction) => {
    mark(false)
    try {
      await request(action)
    } catch {
      mark(true)
    }
  }
  const platform = state.platform
    .replace('darwin-', 'macOS · ')
    .replace('win32-', 'Windows · ')
    .replace('linux-', 'Linux · ')
  return (
    <>
      <section className="updateCard" data-phase={phase}>
        <span className="introMark">
          {locked ? (
            <i className="spinner" />
          ) : phase === 'ready' || phase === 'available' ? (
            <ArrowUpCircle />
          ) : (
            <CircleCheck />
          )}
        </span>
        <div role="status" aria-live="polite">
          <b>
            Shikaki {current}
            {version && version !== current && ' → ' + version}
          </b>
          <small>
            {phase === 'latest'
              ? tr('updateLatest')
              : phase === 'ready'
                ? tr('updateReady')
                : phase === 'scheduled' && state.starts
                  ? version + ' · ' + fmt(state.starts)
                  : phase === 'checking' || phase === 'installing'
                    ? tr('loading')
                    : phase === 'downloading'
                      ? Math.floor(((state.bytes || 0) * 100) / (state.size || 1)) + '%'
                      : platform}
            {state.checked && phase !== 'downloading'
              ? ' · ' + tr('lastChecked') + ' ' + fmt(state.checked)
              : ''}
          </small>
        </div>
        {phase === 'available' && fingerprint && (
          <button className="primary" onClick={() => submit({ action: 'download' })}>
            <Download />
            {tr('updateGet')}
          </button>
        )}
        {phase === 'available' && !fingerprint && value.trim() === state.url && (
          <button className="primary" onClick={() => submit({ action: 'open' })}>
            <ExternalLink />
            {tr('updateGet')}
          </button>
        )}
        {phase === 'ready' && (
          <button
            data-id="installUpdate"
            className="primary"
            disabled={canReplace && blocked}
            onClick={async () => {
              if (!canReplace) return void submit({ action: 'install' })
              const words = tr(busy ? 'updateGoOnHelp' : 'updateRestartHelp')
              if (!(await verify(words, true, tr('updateRestart')))) return
              // What the update stops goes on by itself in the new version.
              await call('park', { body: tr('updateGoOn') }).catch(() => undefined)
              void submit({ action: 'install' })
            }}
          >
            <RefreshCw />
            {tr(canReplace ? 'updateRestart' : 'updateReveal')}
          </button>
        )}
        {(phase === 'checking' || phase === 'downloading') && (
          <button onClick={() => submit({ action: 'cancel' })}>{tr('stop')}</button>
        )}
        {phase === 'downloading' && <progress max={state.size} value={state.bytes} />}
        {state.notes && <p className="releaseNotes">{state.notes}</p>}
      </section>
      {phase === 'ready' && canReplace && blocked && <p className="notice">{tr('updateBlocked')}</p>}
      {(invalid || state.error) && (
        <p className="notice" data-kind="error" role="alert">
          {invalid ? tr('updateConfigError') : tr(errors[state.error!])}
        </p>
      )}
      <Group title={tr('updateSource')}>
        {fingerprint ? (
          <>
            <Row label={new URL(state.url).host} icon={<ShieldCheck />} help={state.url}>
              <button disabled={locked} onClick={() => submit({ action: 'check', url: undefined })}>
                <RefreshCw />
                {tr('update')}
              </button>
            </Row>
            <Switch
              id="autoUpdate"
              label={tr('autoUpdate')}
              help={tr('updateFrequency')}
              checked={state.auto}
              disabled={phase === 'installing' || (locked && !state.auto)}
              change={(enabled) => void submit({ action: 'auto', enabled })}
            />
            <Row label={fingerprintLabel} stack>
              <code className="keyPrint">{fingerprint}</code>
            </Row>
          </>
        ) : (
          <form
            className="setting"
            data-stack
            onSubmit={(e) => {
              e.preventDefault()
              void submit({ action: 'check', url: value.trim() })
            }}
          >
            <span className="settingText">
              <small>{tr('updateManual')}</small>
            </span>
            <span className="settingControl">
              <input
                data-autosave="true"
                className="grow"
                type="url"
                aria-label="HTTPS"
                placeholder="https://"
                required
                name="url"
                value={value}
                disabled={locked}
                onChange={(e) => edit(e.target.value)}
              />
              <button disabled={locked || !value.trim()}>
                <RefreshCw />
                {tr('update')}
              </button>
            </span>
          </form>
        )}
        {!state.managed && (
          <Row label={tr('updateImport')} help={tr('updateImportHelp')}>
            {(fingerprint || value) && (
              <button
                disabled={locked}
                onClick={async () => {
                  if (!fingerprint || (await verify(tr('updateForget'), true, tr('updateForget')))) {
                    edit(undefined)
                    clearLegacy()
                    void submit({ action: 'reset' })
                  }
                }}
              >
                {tr('updateForget')}
              </button>
            )}
            <button disabled={locked} onClick={() => submit({ action: 'import' })}>
              <Download />
              {tr('import')}
            </button>
          </Row>
        )}
      </Group>
    </>
  )
}
