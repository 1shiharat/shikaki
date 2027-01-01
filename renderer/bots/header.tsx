import {
  Archive,
  CalendarClock,
  ChevronDown,
  Ellipsis,
  FileDiff,
  House,
  ListTodo,
  MessageSquare,
  PanelLeftOpen,
  PanelRight,
  Plus,
  Search,
  UserRound
} from 'lucide-react'
import type { Bot } from '../../shared/bots'
import type { Run, Snapshot, Thread } from '../../shared/model'
import type { Checkout } from '../../shared/worktree'
import { locale, tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { keyLabel } from '../shell/tooltip'
import { threadState } from '../sidebar/rows'
import { ago, StateMark } from '../sidebar/state'
import { BotFace } from './face'
import { asked, botMenu, offered, stateOf, type BotTab } from './list'

const tabs = {
  chat: { label: 'conversation', Icon: MessageSquare },
  items: { label: 'botItems', Icon: ListTodo },
  routines: { label: 'botRoutines', Icon: CalendarClock },
  about: { label: 'botAbout', Icon: UserRound }
} as const
/** The top of everything that belongs to a bot. */
export function BotHeader({
  bot,
  snapshot,
  thread,
  checkout,
  run,
  execute,
  keys,
  collapsed,
  areaOpen,
  tab,
  open
}: {
  bot: Bot
  snapshot: Snapshot
  thread: Thread
  checkout?: Checkout
  run: Run
  execute: (key: string) => void
  keys: Record<string, string>
  collapsed: boolean
  areaOpen: boolean
  tab: BotTab
  open: (tab: BotTab) => void
}) {
  const state = stateOf(bot, snapshot)
  const chats = bot.chats.filter((x) => !x.archived)
  const home = thread.id === bot.home
  const counts: Partial<Record<BotTab, number>> = {
    items: asked(bot).length + offered(bot).length,
    routines: bot.routines.filter((x) => x.offered).length
  }
  const go = (sid: number) => void run('select', { sid }).then(() => open('chat'))
  return (
    <header className="chatHeader botHeader">
      {collapsed && (
        <button
          className="iconButton"
          data-id="sidebar"
          data-keys={keyLabel(keys.sidebar)}
          title={tr('showSidebar')}
          onClick={() => execute('sidebar')}
        >
          <PanelLeftOpen />
        </button>
      )}
      <BotFace bot={bot} state={state} size={30} />
      <div className="chatTitle">
        <div className="botTitle">
          <strong className="clip">{bot.name}</strong>
          <small className="clip" data-state={bot.paused ? 'paused' : state}>
            {bot.paused
              ? tr('botPaused')
              : ['waiting', 'running', 'failed'].includes(state)
                ? tr(state)
                : bot.line || tr('botFreshLine')}
          </small>
        </div>
        {tab === 'chat' && (
          <button
            className="branchChip"
            data-id="botTalks"
            aria-haspopup="menu"
            onClick={(e) =>
              openMenu(e, [
                ...chats
                  .sort((a, b) => +(b.id === bot.home) - +(a.id === bot.home) || b.updated - a.updated)
                  .slice(0, 30)
                  .map((x) => ({
                    id: 'talk-' + x.id,
                    label: x.id === bot.home ? tr('botHome') : x.title || tr('new'),
                    detail: x.id === bot.home ? tr('botHomeHelp') : undefined,
                    icon: x.id === bot.home ? <House /> : <StateMark state={threadState(x, snapshot)} />,
                    hint: x.last ? ago(x.updated, Date.now(), locale) : undefined,
                    checked: x.id === thread.id || undefined,
                    run: () => go(x.id)
                  })),
                '-',
                {
                  id: 'botChatNew',
                  label: tr('botChatNew'),
                  icon: <Plus />,
                  run: () => void run('bots', { command: { do: 'chat', id: bot.id } })
                }
              ])
            }
          >
            {home ? <House /> : <MessageSquare />}
            <span className="clip">{home ? tr('botHome') : thread.title || tr('new')}</span>
            <ChevronDown />
          </button>
        )}
      </div>
      <nav className="botTabs" aria-label={bot.name}>
        {(Object.keys(tabs) as BotTab[]).map((key) => {
          const { label, Icon } = tabs[key]
          return (
            <button
              key={key}
              data-tab={key}
              title={tr(label)}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => open(key)}
            >
              <Icon />
              <span>{tr(label)}</span>
              {!!counts[key] && (
                <b className="countBadge" key={counts[key]}>
                  {counts[key]}
                </b>
              )}
            </button>
          )
        })}
      </nav>
      <div className="chatTools">
        <button
          className="toolCount"
          data-id="git"
          data-keys={keyLabel(keys.git)}
          title={tr('changes')}
          onClick={() => execute('git')}
        >
          <FileDiff />
          {!!checkout?.changes && <b key={checkout.changes}>{checkout.changes}</b>}
        </button>
        <button
          className="iconButton"
          data-id="botMenu"
          title={tr('actions')}
          onClick={(e) =>
            openMenu(e, [
              {
                label: tr('searchChat'),
                icon: <Search />,
                hint: keyLabel(keys.search),
                run: () => execute('search')
              },
              !home && {
                label: tr('archive'),
                id: 'archive',
                icon: <Archive />,
                run: () =>
                  void run('organize', { sid: thread.id, archived: true }).then(() =>
                    run('select', { sid: bot.home })
                  )
              },
              '-',
              ...botMenu(bot, run, { open, own: true })
            ])
          }
        >
          <Ellipsis />
        </button>
        <span className="toolGap" />
        <button
          className="iconButton"
          data-id="files"
          data-keys={keyLabel(keys.files)}
          title={tr('workArea')}
          aria-pressed={areaOpen}
          onClick={() => execute('area')}
        >
          <PanelRight />
        </button>
      </div>
    </header>
  )
}
