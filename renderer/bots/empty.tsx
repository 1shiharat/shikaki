import { MessageCircle } from 'lucide-react'
import type { Bot } from '../../shared/bots'
import { tr } from '../i18n'
import { BotFace } from './face'

/** The beginning of a conversation with a bot. Before it has a role, it says that both will find it together. */
export function BotEmpty({ bot, pick }: { bot: Bot; pick: (text: string) => void }) {
  const fresh = !bot.line
  const samples = fresh ? ['botFirst1', 'botFirst2', 'botFirst3'] : ['botAsk1', 'botAsk2', 'botAsk3']
  return (
    <div className="intro botIntro">
      <BotFace bot={bot} size={84} />
      <h2>{bot.name}</h2>
      <p>{fresh ? tr('botFresh') : bot.line}</p>
      <div className="introSamples">
        {samples.map((key) => (
          <button key={key} onClick={() => pick(tr(key))}>
            <MessageCircle />
            <span>{tr(key)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
