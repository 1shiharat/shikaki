import { plugin } from './ipc'
import type { z } from 'zod'
export type Extension = z.infer<typeof plugin>
export type Permission = Extension['permissions'][number]
export function defineExtension(value: Extension): Extension {
  return plugin.parse(value)
}
