import { useEffect, useRef, useState } from 'react'
import { tr } from '../i18n'
import { hasUnsentChanges, verify } from './controls'
import { preferencesStore as storage } from './preferences'

export const modes = ['chat', 'inbox', 'development'] as const
export type Mode = (typeof modes)[number]
/** Pages that work without a folder. */
export const globalPages = ['settings', 'providers', 'aiAccounts', 'org', 'connectors'] as const
export const pages = [...globalPages, 'schedule', 'library'] as const
export type Page = (typeof pages)[number]
export const isPage = (key: string): key is Page => pages.some((x) => x === key)
export const isGlobalPage = (key: string) => globalPages.some((x) => x === key)

export const sidebarLimits = { min: 276, max: 520, initial: 300 }
/**
 * Mode, page and sidebar are independent. Leaving a page always returns to the same work,
 * and changing the mode never touches the tabs next to the conversation.
 */
export function useShell() {
  const [mode, setMode] = useState<Mode>(() => {
    const saved = storage.getItem('mode')
    return modes.find((x) => x === saved) || 'development'
  })
  const [page, setPage] = useState<{ name: Page | ''; section: string; provider: string }>({
    name: '',
    section: 'theme',
    provider: ''
  })
  const [collapsed, setCollapsed] = useState(storage.getItem('compact') === '1')
  const [width, setWidth] = useState(() => {
    const saved = Number(storage.getItem('sidebarWidth'))
    return saved ? Math.max(sidebarLimits.min, Math.min(sidebarLimits.max, saved)) : sidebarLimits.initial
  })
  const origin = useRef<HTMLElement | null>(null)
  /** `renew` is for what starts the page over, even where it is open already. */
  async function navigate(name: Page | '', section = 'theme', provider = '', renew = false) {
    if (
      (renew || (page.name && (name !== page.name || (name === 'org' && section !== page.section)))) &&
      hasUnsentChanges() &&
      !(await verify(tr('discard'), true, tr('discardEdits'), tr('cancelChoice'), true))
    )
      return false
    if (!page.name && document.activeElement instanceof HTMLElement) origin.current = document.activeElement
    setPage({ name, section, provider })
    document.querySelector('.pageView')?.scrollTo(0, 0)
    return true
  }
  useEffect(() => {
    if (page.name) document.querySelector<HTMLElement>('.pageView')?.focus()
    else if (origin.current) {
      if (origin.current.isConnected) origin.current.focus()
      origin.current = null
    }
  }, [page.name])
  function changeMode(value: Mode) {
    storage.setItem('mode', value)
    setMode(value)
  }
  function toggleSidebar(value = !collapsed) {
    storage.setItem('compact', value ? '1' : '0')
    setCollapsed(value)
  }
  function resize(value: number) {
    const next = Math.round(Math.max(sidebarLimits.min, Math.min(sidebarLimits.max, value, innerWidth - 420)))
    storage.setItem('sidebarWidth', String(next))
    setWidth(next)
  }
  return { mode, changeMode, page, navigate, collapsed, toggleSidebar, width, resize }
}
export type Shell = ReturnType<typeof useShell>
