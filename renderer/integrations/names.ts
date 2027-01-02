import { catalog, type Service } from '../../shared/integrations/catalog'
import type { GoogleService } from '../../shared/integrations/google'
import { locale, tr } from '../i18n'

const translated: Partial<Record<Service, string>> = {
  custom: 'customName',
  webhook: 'webhookName',
  calendar: 'calendarName',
  drive: 'driveName'
}
export const serviceName = (id: Service) => {
  const key = translated[id]
  return key ? tr(key) : catalog[id].name
}
/** What the browser shows when it is done. */
export const landing = () => ({
  lang: locale,
  agreed: tr('landAgreed'),
  refused: tr('landRefused'),
  back: tr('landBack')
})
/** As the library of Google Cloud lists them, in every language. */
export const apiNames: Record<GoogleService, string> = {
  gmail: 'Gmail API',
  calendar: 'Google Calendar API',
  drive: 'Google Drive API'
}
