import { Play } from 'lucide-react'
import type { Bot } from '../../shared/bots'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { BotFace } from './face'

/** Stands where one would write, while the bot rests. */
export function Resting({ bot, run }: { bot: Bot; run: Run }) {
  return (
    <div className="resting" role="status">
      <BotFace bot={bot} size={30} />
      <span className="grow">
        <b>{tr('botResting').replace('{name}', bot.name)}</b>
        <small>{tr('botPauseHelp')}</small>
      </span>
      <button
        className="primary"
        data-id="botResume"
        onClick={() => run('bots', { command: { do: 'pause', id: bot.id, on: false } })}
      >
        <Play />
        {tr('botResume')}
      </button>
    </div>
  )
}
