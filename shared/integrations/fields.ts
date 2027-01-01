import type { Service } from './catalog'
import { z } from 'zod'

// Fixed order keeps existing custom adapters and department templates readable.
export type FieldPaths = [string, string, string, string, string, string]
export const defaults: Record<Service, FieldPaths> = {
  mail: ['', 'id', 'sender', 'subject', 'body', 'at'],
  custom: ['items', 'id', 'sender', 'subject', 'body', 'at'],
  slack: ['messages', 'ts', 'user', 'thread_ts', 'text', 'ts'],
  issues: ['', 'id', 'createdUser.name', 'issueId', 'content', 'created'],
  gmail: ['messages', 'id', 'from', 'subject', 'snippet', 'internalDate'],
  calendar: ['items', 'id', 'organizer.email', 'summary', 'description', 'updated'],
  drive: ['comments', 'id', 'author.displayName', 'fileId', 'content', 'createdTime'],
  github: ['', 'id', 'user.login', 'issue_url', 'body', 'created_at'],
  office: ['value', 'id', 'from.emailAddress.address', 'subject', 'bodyPreview', 'receivedDateTime'],
  notion: ['results', 'id', 'created_by.id', 'discussion_id', 'rich_text.0.plain_text', 'created_time'],
  chatwork: ['', 'message_id', 'account.name', 'room_id', 'body', 'send_time'],
  webhook: ['items', 'id', 'sender', 'subject', 'body', 'at']
}
const path = z
  .string()
  .max(128)
  .regex(/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/)
const fields = z.tuple([path.or(z.literal('')), path, path, path, path, path])
export function readPaths(service: Service, value: string): FieldPaths {
  if (!value) return [...defaults[service]]
  try {
    const result = fields.parse(JSON.parse(value))
    if (service === 'mail' && result[0]) throw Error('Mapping')
    return result
  } catch {
    throw Error('Invalid input')
  }
}
export function validMapping(value: string) {
  try {
    readPaths('custom', value)
    return true
  } catch {
    return false
  }
}
