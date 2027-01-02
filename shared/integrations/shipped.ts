import type { Client } from './google'
/**
 * A Google client of type "Desktop app" that belongs to the project itself. While it is empty everybody
 * registers their own once. Filled in, the steps for that disappear. The window must not import this file.
 */
export const shippedClient: Client = { clientId: '', secret: '' }
