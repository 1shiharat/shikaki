import { useEffect, useState } from 'react'
import { Bot, ShieldCheck } from 'lucide-react'
import type { Reply } from '../../shared/ipc'
import { engines } from '../../core/browser/address'
import type { SitePowers, Power, Verdict } from '../../shared/browser'
import type { Run } from '../../shared/model'
import { powerNames } from '../browser/asks'
import { openBring } from '../browser/bring'
import { openLogins } from '../browser/logins'
import { chooseEngine, engineNames, useEngine } from '../browser/engine'
import { allowIdeas, showMarkBar, useIdeas, useMarkBar } from '../browser/kept'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { toast } from '../shell/toast'
import { Group, Row } from './parts'

const said = (site: SitePowers) =>
  (Object.entries(site.powers) as [Power, Verdict][])
    .map(
      ([power, verdict]) => tr(powerNames[power]) + ': ' + tr(verdict === 'allow' ? 'allowedOnce' : 'refused')
    )
    .join(' · ')
/** Search, what sites may do, and everything the browser keeps on this computer. */
export function BrowserSettings({ run }: { run: Run }) {
  const engine = useEngine()
  const ideas = useIdeas()
  const bar = useMarkBar()
  const [sites, setSites] = useState<SitePowers[]>([])
  const load = () =>
    void window.shikaki
      .call('sites')
      .then(setSites)
      .catch(() => undefined)
  useEffect(load, [])
  const [agent, setAgent] = useState<Reply<'agentSites'>>()
  useEffect(() => {
    void window.shikaki
      .call('agentSites', { action: 'list' })
      .then(setAgent)
      .catch(() => undefined)
  }, [])
  async function clear(what: 'signIns' | 'agent' | 'cache' | 'history' | 'logins', question: string) {
    if (!(await verify(question, true, tr('clearNow'), tr('cancelChoice'), true))) return
    await run('clearBrowser', { what: [what] })
    toast(tr('cleared'), { kind: 'done' })
  }
  return (
    <>
      <Group>
        <Row label={tr('searchWith')} help={tr('searchWithHelp')} control>
          <select
            data-id="searchEngine"
            value={engine}
            onChange={(e) => chooseEngine(engines.find((x) => x === e.target.value) ?? engine)}
          >
            {engines.map((x) => (
              <option key={x} value={x}>
                {engineNames[x]}
              </option>
            ))}
          </select>
        </Row>
        <Row label={tr('ideasOn')} help={tr('ideasOnHelp')} control>
          <input
            type="checkbox"
            role="switch"
            data-id="ideasOn"
            checked={ideas}
            onChange={(e) => allowIdeas(e.target.checked)}
          />
        </Row>
        <Row label={tr('markBarOn')} control>
          <input
            type="checkbox"
            role="switch"
            data-id="markBarOn"
            checked={bar}
            onChange={(e) => showMarkBar(e.target.checked)}
          />
        </Row>
      </Group>
      <Group>
        <Row label={tr('bringTitle')} help={tr('bringHelp')}>
          <button data-id="openBring" onClick={openBring}>
            {tr('bringOpen')}
          </button>
        </Row>
      </Group>
      <Group>
        <Row label={tr('logins')} help={tr('loginsHelp')}>
          <button data-id="openLogins" onClick={() => openLogins()}>
            {tr('loginsOpen')}
          </button>
        </Row>
      </Group>
      <Group title={tr('agentBrowser')} help={tr('agentBrowserHelp')} id="agentBrowser">
        <Row label={tr('agentUses')} help={tr('agentUsesHelp')} control>
          <input
            type="checkbox"
            role="switch"
            data-id="agentUses"
            checked={agent?.on ?? true}
            onChange={(e) =>
              void run('agentSites', { action: 'use', on: e.target.checked }).then((x) => x && setAgent(x))
            }
          />
        </Row>
        {agent?.sites.map(({ origin, level }) => (
          <Row
            key={origin}
            label={origin.replace(/^https:\/\//, '')}
            help={tr(level === 'act' ? 'agentMayAct' : 'agentMayLook')}
          >
            <button
              onClick={() =>
                void run('agentSites', { action: 'remove', origin }).then((x) => {
                  if (!x) return
                  setAgent(x)
                  toast(tr('removed'), { kind: 'done' })
                })
              }
            >
              {tr('withdraw')}
            </button>
          </Row>
        ))}
        {!agent?.sites.length && <Row label={tr('noAgentSites')} icon={<Bot />} />}
        <Row label={tr('agentSignIns')} help={tr('agentSignInsHelp')}>
          <button data-id="clearAgent" onClick={() => void clear('agent', tr('agentSignInsAsk'))}>
            {tr('clearNow')}
          </button>
        </Row>
      </Group>
      <Group title={tr('sitePowers')} help={tr('sitePowersHelp')} id="sitePowers">
        {sites.length ? (
          sites.map((site) => (
            <Row key={site.origin} label={site.origin.replace(/^https:\/\//, '')} help={said(site)}>
              <button
                onClick={() =>
                  void run('site', { origin: site.origin }).then(() => {
                    load()
                    toast(tr('removed'), { kind: 'done' })
                  })
                }
              >
                {tr('withdraw')}
              </button>
            </Row>
          ))
        ) : (
          <Row label={tr('noSitePowers')} icon={<ShieldCheck />} />
        )}
      </Group>
      <Group title={tr('browserData')} help={tr('browserDataHelp')}>
        <Row label={tr('clearPast')} help={tr('clearPastHelp')}>
          <button
            data-id="clearHistory"
            onClick={() =>
              void clear(
                'history',
                tr('clearPastAsk').replace('{when}', () => tr('allTime'))
              )
            }
          >
            {tr('clearNow')}
          </button>
        </Row>
        <Row label={tr('logins')} help={tr('clearLoginsHelp')}>
          <button data-id="clearLogins" onClick={() => void clear('logins', tr('clearLoginsAsk'))}>
            {tr('clearNow')}
          </button>
        </Row>
        <Row label={tr('siteData')} help={tr('siteDataHelp')}>
          <button data-id="clearSignIns" onClick={() => void clear('signIns', tr('siteDataAsk'))}>
            {tr('clearNow')}
          </button>
        </Row>
        <Row label={tr('siteCache')} help={tr('siteCacheHelp')}>
          <button data-id="clearCache" onClick={() => void clear('cache', tr('siteCacheAsk'))}>
            {tr('clearNow')}
          </button>
        </Row>
      </Group>
    </>
  )
}
