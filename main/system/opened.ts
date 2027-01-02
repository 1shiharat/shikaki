import { linkStart, readLink } from '../../shared/organization/invitation'
import { inputs, type Payload } from '../../shared/ipc'

/**
 * Links for joining an organization that were opened elsewhere. They only bring the page up with the
 * link filled in: what it leads to is shown there, and joining stays a decision of the person.
 */
export function opened(app: Electron.App) {
  let link = ''
  let tell = () => {}
  const take = (value: string | undefined) => {
    if (!value || !readLink(value)) return
    link = value
    tell()
  }
  const among = (args: string[]) => args.find((x) => x.startsWith(linkStart))
  app.on('open-url', (event, url) => {
    event.preventDefault()
    take(url)
  })
  app.on('second-instance', (_, args) => take(among(args)))
  take(among(process.argv))
  return {
    /** From now on the window hears of a link. One from before waits to be asked for. */
    listen: (act: () => void) => (tell = act),
    actions: {
      openedLink: [
        inputs.openedLink,
        ({ taken }: Payload<'openedLink'>) => {
          // It stays until the page that shows it has it, so turning back on the way loses nothing.
          if (taken && taken === link) link = ''
          return link
        }
      ] as const
    }
  }
}
