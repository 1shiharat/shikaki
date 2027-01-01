import type { MenuItemConstructorOptions as Item } from 'electron'
import type { Presence, SystemWord } from '../../shared/presence'

type Act = (key: string) => void
const line: Item = { type: 'separator' }
/**
 * The menu of the app. It does what the window does for the same key. The window hears a key first, and the
 * menu only what nobody wanted. Elsewhere than on a Mac the menu would come first, so there it only shows them.
 */
export function menuOf(
  { words, keys }: Pick<Presence, 'words' | 'keys'>,
  act: Act,
  app: { mac: boolean; name: string; quick: string }
): Item[] {
  const key = (id: string): Partial<Item> =>
    keys[id]
      ? { accelerator: 'CommandOrControl+' + keys[id].toUpperCase(), registerAccelerator: app.mac }
      : {}
  const item = (word: SystemWord, id: string = word): Item => ({
    id,
    label: words[word],
    ...key(id),
    click: () => act(id)
  })
  const role = (word: SystemWord, role: Item['role']): Item => ({
    label: words[word].replace('{name}', app.name),
    role
  })
  const settings = [item('settings'), item('update')]
  return [
    ...(app.mac
      ? [
          {
            label: app.name,
            submenu: [
              role('aboutApp', 'about'),
              line,
              ...settings,
              line,
              { ...role('services', 'services'), submenu: [] },
              line,
              role('hideApp', 'hide'),
              role('hideOthers', 'hideOthers'),
              role('menuShowAll', 'unhide'),
              line,
              role('quitApp', 'quit')
            ]
          }
        ]
      : []),
    {
      label: words.menuFile,
      submenu: [
        item('new'),
        item('botNew', 'newBot'),
        {
          id: 'quick',
          label: words.quickOpen,
          ...(app.quick && { accelerator: app.quick, registerAccelerator: false }),
          click: () => act('quick')
        },
        line,
        item('open'),
        item('past'),
        item('export'),
        line,
        // The key for closing belongs to the tab in front, which the window decides.
        { id: 'closeWindow', label: words.closeWindow, click: () => act('closeWindow') },
        ...(app.mac ? [] : [line, ...settings, line, role('quitApp', 'quit')])
      ]
    },
    {
      label: words.edit,
      submenu: [
        role('menuUndo', 'undo'),
        role('menuRedo', 'redo'),
        line,
        role('cut', 'cut'),
        role('copy', 'copy'),
        role('menuPaste', 'paste'),
        role('menuPastePlain', 'pasteAndMatchStyle'),
        role('selectAll', 'selectAll')
      ]
    },
    {
      label: words.menuView,
      submenu: [
        item('toggleSidebar', 'sidebar'),
        line,
        item('files'),
        item('changes', 'git'),
        item('terminal'),
        item('browser', 'preview'),
        line,
        item('zoomIn'),
        item('zoomOut'),
        line,
        role('fullScreen', 'togglefullscreen')
      ]
    },
    {
      label: words.menuGo,
      submenu: [
        item('palette'),
        item('searchChat', 'search'),
        line,
        item('today'),
        item('inbox'),
        item('schedule'),
        item('library'),
        item('hub'),
        line,
        item('back'),
        item('forward')
      ]
    },
    {
      label: words.menuWindow,
      ...(app.mac && { role: 'window' as const }),
      submenu: [
        role('minimize', 'minimize'),
        role('menuZoom', 'zoom'),
        ...(app.mac ? [line, role('toFront', 'front')] : [])
      ]
    }
  ]
}
/** Next to the clock: what goes on, the way back to the window, and the way out. */
export function trayMenu(words: Presence['words'], act: Act, name: string, working: number): Item[] {
  return [
    ...(working
      ? [{ id: 'working', label: words.menuWorking.replace('{n}', String(working)), enabled: false }, line]
      : []),
    { id: 'openApp', label: words.openApp.replace('{name}', name), click: () => act('openApp') },
    { id: 'quick', label: words.quickOpen, click: () => act('quick') },
    { id: 'new', label: words.new, click: () => act('new') },
    line,
    { id: 'quit', label: words.quitApp.replace('{name}', name), click: () => act('quit') }
  ]
}
