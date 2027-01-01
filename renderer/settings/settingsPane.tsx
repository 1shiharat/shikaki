import { useContext } from 'react'
import { Compass, SearchX } from 'lucide-react'
import { copyright, release } from '../../shared/identity'
import type { Run, Snapshot } from '../../shared/model'
import type { Preferences } from '../../shared/theme'
import { tr } from '../i18n'
import { OwnMemory } from '../knowledge/own'
import { Mark } from '../shell/welcome'
import { Appearance } from './appearance'
import { BrowserSettings } from './browser'
import { Keys } from './keys'
import { Mobile } from './mobile'
import { Group, PageHead, Row, SettingsSearch, useMatch } from './parts'
import { Plugins } from './plugins'
import { UpdatePanel } from './updates'

export const categories = [
  'theme',
  'memory',
  'browser',
  'keys',
  'plugins',
  'mobile',
  'update',
  'about'
] as const
type Category = (typeof categories)[number]
const helps = {
  theme: 'themeHelp',
  memory: 'memoryHelp',
  browser: 'browserHelp',
  keys: 'keysHelp',
  plugins: 'pluginsHelp',
  mobile: 'mobileHelp',
  update: 'updateHelp',
  about: undefined
} as const
export function SettingsPane({
  category,
  language,
  data,
  run,
  opt,
  save,
  write,
  body,
  returnToChat
}: {
  category: string
  language: React.ReactNode
  data: Snapshot
  run: Run
  opt: Preferences
  save: (value: Preferences) => void
  write: (text: string) => void
  body: string
  returnToChat: () => void
}) {
  const query = useContext(SettingsSearch).trim()
  const match = useMatch()
  const content: Record<Category, () => React.ReactNode> = {
    theme: () => <Appearance {...{ opt, save, run, language }} />,
    memory: () => <OwnMemory run={run} kept={data.kept} />,
    browser: () => <BrowserSettings run={run} />,
    keys: () => <Keys {...{ opt, save }} />,
    plugins: () => <Plugins {...{ data, run, opt, save, body, write, returnToChat }} />,
    mobile: () => <Mobile run={run} />,
    update: () => (
      <UpdatePanel
        legacy={opt.url}
        clearLegacy={() => save({ ...opt, url: undefined })}
        busy={!!data.running.length || !!data.queue.length}
      />
    ),
    about: () => (
      <>
        <div className="aboutCard">
          <Mark size={44} />
          <b>Shikaki</b>
          <small>
            {release} · {copyright}
          </small>
        </div>
        <Group>
          <Row label={tr('guideAgain')} help={tr('guideAgainHelp')} icon={<Compass />}>
            <button
              data-id="restartGuide"
              onClick={() => {
                returnToChat()
                void run('guide', { mode: 'choose' })
              }}
            >
              {tr('guideStart')}
            </button>
          </Row>
          <Row label={tr('contact')} help={tr('contactInfo')} />
          <Row label={tr('signing')} help={tr('signingInfo')} />
        </Group>
      </>
    )
  }
  if (query)
    return (
      <div className="sheet searching">
        {categories
          .filter((key) => key !== 'mobile' && key !== 'update')
          .map((key) => (
            <section key={key} className="found" data-category={key}>
              <h1>{tr(key)}</h1>
              {/* Asking for a page by its name shows all of it. */}
              <SettingsSearch value={match(tr(key)) ? '' : query}>{content[key]()}</SettingsSearch>
            </section>
          ))}
        <p className="noHits">
          <SearchX />
          {tr('noHits')}
        </p>
      </div>
    )
  const shown = categories.find((x) => x === category) ?? 'theme'
  return (
    <div className="sheet" key={shown}>
      <PageHead title={tr(shown)} help={helps[shown] && tr(helps[shown])} />
      {content[shown]()}
    </div>
  )
}
