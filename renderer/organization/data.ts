import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { Run } from '../../shared/model'
import type { Reply } from '../../shared/ipc'
import type { DirectoryResult } from '../../shared/organization/directory'
import type { OrganizationState, Report } from '../../shared/organization/report'
import type { Query, Statistics } from '../../shared/organization/statistics'
import { aggregate } from '../../shared/organization/usage'
import { locale, tr } from '../i18n'

/** What this person may do. A directly connected database only knows administrators and everybody else. */
export function abilities(org: OrganizationState) {
  const admin = ['owner', 'admin'].includes(org.access)
  const can = (right: string) => (org.schema ? org.rights.includes(right) : admin)
  return {
    can,
    /** Departments, hand-overs, records and sign-in need the gateway. */
    gateway: !!org.schema,
    everyone: org.schema ? org.rights.includes('read') : true
  }
}
export type OrgProps = { org: OrganizationState; run: Run; open: (section: string) => void }

/** Whether the organization answered last time. What could not be read is read again once it does. */
export const Reachable = createContext(true)

/** Reads once when shown and again on request. The last answer stays while a new one is on its way. */
export function useRead<T>(read: () => Promise<T | undefined>, scope: string) {
  const [data, setData] = useState<T>()
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const latest = useRef(0)
  const reload = async () => {
    const turn = ++latest.current
    setState('loading')
    const value = await read().catch(() => undefined)
    if (turn !== latest.current) return
    if (value !== undefined) setData(value)
    setState(value === undefined ? 'failed' : 'ready')
  }
  useEffect(() => {
    void reload()
    return () => {
      latest.current++
    }
  }, [scope])
  const reachable = useContext(Reachable)
  useEffect(() => {
    if (reachable && state === 'failed') void reload()
  }, [reachable])
  return { data, setData, state, reload }
}
export const useDirectory = (run: Run, wanted: boolean) =>
  useRead<DirectoryResult | null>(
    async () => (wanted ? run('directory', { command: { action: 'directory' } }) : null),
    String(wanted)
  )

/** Both kinds of organization answer the same questions about use. */
export function useStatistics(org: OrganizationState, run: Run, query: Query, report?: Report) {
  const { data, state, reload } = useRead<Reply<'statistics'>>(
    async () => (org.schema ? run('statistics', query) : undefined),
    org.schema ? JSON.stringify(query) : 'report'
  )
  if (org.schema) return { data, state, reload }
  const local: Statistics | undefined = report && aggregate(report.rows, query, org)
  return { data: local, state: local ? ('ready' as const) : ('loading' as const), reload }
}
export const today = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)

export const money = (value: number | null | undefined) =>
  value == null
    ? tr('unknown')
    : new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: value !== 0 && Math.abs(value) < 1 ? 4 : value < 100 ? 2 : 0,
        minimumFractionDigits: 0
      }).format(value)
export const count = (value: number | null | undefined) =>
  value == null
    ? tr('unknown')
    : new Intl.NumberFormat(locale, {
        notation: value >= 100000 ? 'compact' : 'standard',
        maximumFractionDigits: value >= 100000 ? 1 : 0
      }).format(value)
export const percent = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value)
    ? '—'
    : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: value < 0.1 ? 1 : 0 }).format(
        value
      )
export function span(ms: number | null) {
  if (ms == null || !Number.isFinite(ms)) return '—'
  const seconds = ms / 1000
  const [value, unit] = seconds < 90 ? ([seconds, 'second'] as const) : ([seconds / 60, 'minute'] as const)
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    maximumFractionDigits: value < 10 ? 1 : 0
  }).format(value)
}
export const shortDay = (day: string) =>
  new Date(day + 'T12:00').toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })
