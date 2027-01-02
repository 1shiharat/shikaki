import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Bookmark,
  Building2,
  Cable,
  Calendar,
  Download,
  Globe,
  Info,
  Keyboard,
  Palette as Colors,
  Puzzle,
  Search,
  SlidersHorizontal,
  Smartphone,
  UsersRound
} from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import { langs, language, locale, tr } from '../i18n'
import { Accounts } from '../integrations/accounts'
import { Organization } from '../organization/org'
import { Library } from '../playbooks/library'
import { choose } from '../skills/chosen'
import { AiAccounts } from '../settings/aiAccounts'
import { SettingsSearch } from '../settings/parts'
import type { init } from '../settings/preferences'
import { Schedule } from '../settings/schedule'
import { SettingsPane } from '../settings/settingsPane'
import { Providers } from '../settings/providers'
import { beginField, changeField } from './controls'
import type { Page, Shell } from './useShell'
import { Checklist } from './welcome'

const sections = {
  theme: Colors,
  memory: Bookmark,
  browser: Globe,
  keys: Keyboard,
  plugins: Puzzle,
  mobile: Smartphone,
  update: Download,
  about: Info
}
const accounts = { aiAccounts: UsersRound, providers: SlidersHorizontal, connectors: Cable } as const
type Props = {
  shell: Shell
  snapshot: Snapshot
  run: Run
  preferences: ReturnType<typeof init>
  save: (value: ReturnType<typeof init>) => void
  setLocale: (value: typeof locale) => void
  draft: string
  setDraft: (value: string) => void
  annotate: (value: string) => void
  openAgent: (agent: string) => void
}
/** Settings, accounts and organization share one full window layout. */
export function Pages(props: Props) {
  const { shell, snapshot, run } = props
  const { name, section, provider } = shell.page
  const ready = !!snapshot.t && !!snapshot.folderTrust?.accepted
  const sid = snapshot.t?.id ?? 0
  // A permission change must also discard previously loaded organization content.
  const scope = snapshot.org?.blocked ? snapshot.org.org + ':blocked' : snapshot.org?.org
  const [query, search] = useState('')
  const go = (key: string, part?: string) => void shell.navigate(key as Page | '', part)
  useEffect(() => {
    if (!ready && (name === 'schedule' || name === 'library')) go('')
  }, [ready, name])
  const link = (key: Page, Icon: typeof Cable) => (
    <button
      key={key}
      data-id={key}
      aria-current={name === key ? 'page' : undefined}
      onClick={() => {
        search('')
        go(key)
      }}
    >
      <Icon />
      {tr(key)}
    </button>
  )
  return (
    <div className="pages">
      <nav className="pageMenu" aria-label={tr('settings')}>
        <button className="backToWork" data-id="backToWork" onClick={() => go('')}>
          <ArrowLeft />
          {tr('back')}
          <kbd>esc</kbd>
        </button>
        <label className="sideSearch">
          <Search />
          <input
            type="search"
            data-id="settingsSearch"
            placeholder={tr('searchSettings')}
            aria-label={tr('searchSettings')}
            value={query}
            onChange={(e) => {
              search(e.target.value)
              if (e.target.value && name !== 'settings') go('settings')
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || !query) return
              e.stopPropagation()
              search('')
            }}
          />
        </label>
        <h2>{tr('settings')}</h2>
        {Object.entries(sections).map(([key, Icon]) => (
          <button
            key={key}
            data-category={key}
            aria-current={!query && name === 'settings' && section === key ? 'page' : undefined}
            onClick={() => {
              search('')
              go('settings', key)
            }}
          >
            <Icon />
            {tr(key)}
          </button>
        ))}
        <h2>{tr('providers')}</h2>
        {Object.entries(accounts).map(([key, Icon]) => link(key as Page, Icon))}
        {ready && (
          <>
            <h2>{tr('workParts')}</h2>
            {link('library', BookOpen)}
            {link('schedule', Calendar)}
          </>
        )}
        <h2>{tr('org')}</h2>
        {link('org', Building2)}
      </nav>
      <div
        key={name}
        tabIndex={-1}
        role="region"
        aria-label={tr(name)}
        className={'panel pageView ' + name + '-panel'}
        onFocusCapture={(e) => {
          if (name !== 'schedule') beginField(e.target)
        }}
        onChangeCapture={(e) => {
          if (name !== 'schedule') changeField(e.target, name === 'org')
        }}
      >
        {ready && snapshot.guide?.mode !== 'solo' && (
          <Checklist key={sid} snapshot={snapshot} run={run} show={go} />
        )}
        {name === 'library' && ready ? (
          <Library
            key={sid + ':' + scope}
            {...{ run, sid, snapshot }}
            annotate={(text) => {
              props.annotate(text)
              go('')
            }}
            use={(skill) => {
              if (choose(sid, skill)) go('')
            }}
          />
        ) : name === 'connectors' ? (
          <Accounts
            key={scope}
            {...{ run, snapshot }}
            providers={() => void shell.navigate('providers')}
            openInbox={() => {
              void shell.navigate('').then((left) => left && shell.changeMode('inbox'))
            }}
            org={snapshot.org?.blocked ? undefined : snapshot.org?.name}
            rights={snapshot.org?.schema ? snapshot.org.rights : undefined}
          />
        ) : name === 'org' ? (
          <Organization
            catalog={snapshot}
            section={section}
            open={(part) => go('org', part)}
            show={go}
            key={snapshot.org?.org}
            run={run}
            annotate={props.annotate}
          />
        ) : name === 'schedule' && ready ? (
          <Schedule key={sid} data={snapshot} sid={sid} run={run} />
        ) : name === 'aiAccounts' ? (
          <AiAccounts data={snapshot} run={run} initial={provider} />
        ) : name === 'providers' ? (
          <Providers
            manageAccounts={(value) => void shell.navigate('aiAccounts', 'theme', value)}
            {...{ run, data: snapshot }}
            launch={props.openAgent}
          />
        ) : (
          <SettingsSearch value={query}>
            <SettingsPane
              key={sid}
              category={section}
              language={<LanguageSelect change={props.setLocale} />}
              data={snapshot}
              run={run}
              opt={props.preferences}
              save={props.save}
              write={props.setDraft}
              body={props.draft}
              returnToChat={() => go('')}
            />
          </SettingsSearch>
        )}
      </div>
    </div>
  )
}
export function LanguageSelect({ change }: { change: (value: typeof locale) => void }) {
  return (
    <select
      data-id="locale"
      aria-label={tr('language')}
      value={locale}
      onChange={(e) => change(language(e.target.value))}
    >
      {Object.entries(langs).map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  )
}
