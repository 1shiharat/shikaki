import { FolderPlus, Settings, ShieldCheck, UsersRound, ExternalLink } from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import { language, locale, providerName, tr } from '../i18n'
import { themes } from '../../shared/theme'
import type { init } from '../settings/preferences'
import { LanguageSelect } from './pages'
import { ProviderMark } from './providerMark'
import { Mark } from './welcome'

/** Sidebar shown before any folder has been opened. */
export function LaunchSide({
  snapshot,
  run,
  execute,
  preferences,
  save,
  setLocale
}: {
  snapshot: Snapshot
  run: Run
  execute: (key: string) => void
  preferences: ReturnType<typeof init>
  save: (value: ReturnType<typeof init>) => void
  setLocale: (value: ReturnType<typeof language>) => void
}) {
  const names = Object.keys(themes) as (keyof typeof themes)[]
  return (
    <>
      <div className="windowBar" />
      <h1 className="launchMark">
        <Mark size={22} />
        Shikaki
      </h1>
      <button className="newChat" data-id="openFolder" onClick={() => run('folder')}>
        <FolderPlus />
        {tr('open')}
      </button>
      <div className="launchProviders">
        <span className="sideLabel">{tr('providers')}</span>
        {['claude', 'codex', 'gemini', 'opencode', 'offline'].map((name) => {
          const found = name === 'offline' ? !!snapshot.offlineModel : snapshot.detected.includes(name)
          return (
            <button key={name} data-found={found} onClick={() => execute('aiAccounts')}>
              <ProviderMark name={name} />
              <span className="grow clip">{providerName(name)}</span>
              {found && <small>{tr('detectedHere')}</small>}
            </button>
          )
        })}
      </div>
      <span className="grow" />
      <label className="launchField">
        {tr('theme')}
        <select
          aria-label={tr('theme')}
          data-id="appearance"
          value={
            preferences.system
              ? 'system'
              : names.find((k) => themes[k].bg === preferences.theme.bg) || 'light'
          }
          onChange={(e) => {
            const name = names.find((k) => k === e.target.value)
            save({
              ...preferences,
              system: !name,
              ...(name && { theme: { ...themes[name], size: preferences.theme.size ?? 14 } })
            })
          }}
        >
          <option value="system">{tr('followSystem')}</option>
          {names.map((k) => (
            <option key={k} value={k}>
              {tr(k)}
            </option>
          ))}
        </select>
      </label>
      <label className="launchField" key={locale}>
        {tr('language')}
        <LanguageSelect change={setLocale} />
      </label>
      <div className="footRow">
        <button className="grow" data-id="aiAccounts" onClick={() => execute('aiAccounts')}>
          <UsersRound />
          <span className="clip">{tr('aiAccounts')}</span>
        </button>
        <button
          className="iconButton"
          data-id="settings"
          title={tr('settings')}
          onClick={() => execute('settings')}
        >
          <Settings />
        </button>
      </div>
    </>
  )
}
/** Asked once per folder, because repository settings can start programs. */
export function TrustFolder({ snapshot, run }: { snapshot: Snapshot; run: Run }) {
  const trust = snapshot.folderTrust!
  return (
    <section className="trust" aria-labelledby="trust-heading">
      <span className="introMark">
        <ShieldCheck />
      </span>
      <h2 id="trust-heading">{tr('trustThis')}</h2>
      <code>{trust.path}</code>
      {snapshot.began?.kind === 'pull' && (
        <div className="trustParent" data-id="trustPull">
          <b>
            #{snapshot.began.number} {snapshot.began.title}
          </b>
          {tr('hubTrust').replace('{name}', snapshot.began.author || '—')}
          <button
            className="quietButton"
            data-id="readPull"
            onClick={() => void run('link', { url: snapshot.began!.url + '/files' })}
          >
            <ExternalLink />
            {tr('hubRead')}
          </button>
        </div>
      )}
      {trust.repositories?.map((dir) => (
        <div key={dir} className="trustParent">
          <b>{tr('parentGit')}</b>
          <code data-id="parentGit">{dir}</code>
        </div>
      ))}
      <p>{tr('trustReason')}</p>
      <div className="trustActions">
        <button onClick={() => run('folder')}>{tr('openOther')}</button>
        {trust.id && (
          <button
            className="primary"
            data-id="trustFolder"
            onClick={() => run('trustFolder', { sid: snapshot.t!.id, identity: trust.id })}
          >
            <ShieldCheck />
            {tr(trust.repositories?.length ? 'trustBoth' : 'trustThis')}
          </button>
        )}
      </div>
    </section>
  )
}
