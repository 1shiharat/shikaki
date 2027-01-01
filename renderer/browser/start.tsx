import { useEffect, useState } from 'react'
import { ArrowRight, Bookmark, Folder, Globe, HatGlasses, History, RotateCw, Server } from 'lucide-react'
import { siteName } from '../../core/browser/address'
import type { Place } from '../../core/browser/suggest'
import { tr } from '../i18n'
import { childrenOf, SiteIcon, useMarks } from './kept'
import type { ShelfKind } from './shelf'
import { folderMenu } from './star'

/** A new page: what runs here, where the person often goes and what they keep. */
export function Start({
  ports,
  detect,
  secret,
  open,
  openBeside,
  show
}: {
  ports: number[] | undefined
  detect: () => void
  secret?: boolean
  open: (url: string) => void
  openBeside: (url: string) => void
  show: (kind: ShelfKind) => void
}) {
  const [often, setOften] = useState<Place[]>([])
  const marks = useMarks()
  const top = childrenOf(marks, 0).slice(0, 8)
  useEffect(() => {
    void window.shikaki
      .call('often')
      .then(setOften)
      .catch(() => undefined)
  }, [])
  const tile = (key: string | number, name: string, icon: React.ReactNode, url?: string) => ({
    key,
    name,
    icon,
    url
  })
  const row = (tiles: ReturnType<typeof tile>[], choose?: (at: Element, key: string | number) => void) => (
    <div className="startTiles">
      {tiles.map((x) => (
        <button
          key={x.key}
          title={x.url ?? x.name}
          onClick={(e) => {
            if (!x.url) choose?.(e.currentTarget, x.key)
            else if (e.metaKey || e.ctrlKey) openBeside(x.url)
            else open(x.url)
          }}
          onAuxClick={(e) => e.button === 1 && x.url && openBeside(x.url)}
        >
          <i>{x.icon}</i>
          <span className="clip">{x.name}</span>
        </button>
      ))}
    </div>
  )
  const empty = secret || (!often.length && !top.length)
  return (
    <div className="startPage" data-empty={empty}>
      {empty && (
        <header>
          {secret ? <HatGlasses /> : <Globe />}
          <b>{tr(secret ? 'secretIntro' : 'browserIntro')}</b>
          <p>{tr(secret ? 'secretHelp' : 'browserIntroHelp')}</p>
        </header>
      )}
      <section>
        <h3>
          {tr('runningHere')}
          <button className="iconButton" title={tr('findServers')} onClick={detect}>
            <RotateCw />
          </button>
        </h3>
        {ports?.length ? (
          <div className="serverList">
            {ports.map((port) => (
              <button key={port} data-port={port} onClick={() => open(`http://localhost:${port}/`)}>
                <Server />
                <span>localhost:{port}</span>
                <ArrowRight />
              </button>
            ))}
          </div>
        ) : (
          <small>{tr(ports ? 'noServers' : 'loading')}</small>
        )}
      </section>
      {!secret && !!often.length && (
        <section data-id="oftenSites">
          <h3>
            {tr('oftenSites')}
            <button
              className="iconButton"
              title={tr('browserPast')}
              data-id="allPast"
              onClick={() => show('past')}
            >
              <History />
            </button>
          </h3>
          {row(often.map((x) => tile(x.url, x.kept || siteName(x.url), <SiteIcon url={x.url} />, x.url)))}
        </section>
      )}
      {!!top.length && (
        <section data-id="startMarks">
          <h3>
            {tr('bookmarks')}
            <button
              className="iconButton"
              title={tr('bookmarks')}
              data-id="allMarks"
              onClick={() => show('kept')}
            >
              <Bookmark />
            </button>
          </h3>
          {row(
            top.map((x) =>
              tile(
                x.id,
                x.title || siteName(x.url ?? ''),
                x.url ? <SiteIcon url={x.url} /> : <Folder />,
                x.url
              )
            ),
            (at, key) => {
              const folder = marks.find((x) => x.id === key)
              if (folder) folderMenu(at, marks, folder, { open, openBeside })
            }
          )}
        </section>
      )}
    </div>
  )
}
