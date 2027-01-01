import { useState } from 'react'
import { Square } from 'lucide-react'
import type { Bot } from '../../shared/bots'
import { tr } from '../i18n'
import { BotFace } from '../bots/face'
import { ProviderMark } from '../shell/providerMark'
import { useNow } from '../shell/useNow'
import { clock } from '../sidebar/state'

const doing = {
  thinking: 'doThinking',
  think: 'doThinking',
  writing: 'doWriting',
  command: 'doCommand',
  read: 'doRead',
  edit: 'doEdit',
  search: 'doSearch',
  web: 'doWeb',
  ask: 'doAsk',
  remember: 'doRemember',
  forget: 'doRemember',
  tidy: 'doRemember',
  role: 'doRole',
  routine: 'doTool',
  item: 'doTool',
  hand: 'doTool',
  look: 'seesPage',
  use: 'usesPage',
  tool: 'doTool',
  shorten: 'doShorten',
  agents: 'doAgents'
}
/** What the AI does right now, for how long, and the way to end it. */
export function Live({
  step,
  since,
  provider,
  bot,
  stop
}: {
  step?: { kind: keyof typeof doing; text: string }
  since?: number
  provider: string
  bot?: Pick<Bot, 'id' | 'hue' | 'seed' | 'picture' | 'paused'>
  stop: () => void
}) {
  const now = useNow(1000)
  const [stopping, setStopping] = useState(false)
  const label = stopping ? tr('stopping') : tr(doing[step?.kind || 'thinking'])
  return (
    <div className="live" role="status">
      <span className="livePulse">
        {bot ? <BotFace bot={bot} size={22} /> : <ProviderMark name={provider} />}
      </span>
      <span className="liveText" key={label}>
        {label}
      </span>
      {!!since && <time className="tabular">{clock(now - since)}</time>}
      <button
        className="iconButton"
        data-id="stopLive"
        title={tr('stop')}
        disabled={stopping}
        onClick={() => {
          setStopping(true)
          stop()
        }}
      >
        <Square />
      </button>
    </div>
  )
}
