type Setting =
  | 'mode'
  | 'sidebarWidth'
  | 'compact'
  | 'widths'
  | 'areaWidth'
  | 'treeWidth'
  | 'develop'
  | 'poll'
  | 'draftConsent'
  | 'linkAI'
  | 'folded'
  | 'botsFolded'
  | 'botsResting'
  | 'options'
  | 'sort'
  | 'listOrder'
  | 'lang'
  | 'talk'
  | 'engine'
  | 'ideas'
  | 'markBar'
  | 'looks'
  | 'quickFolder'
  | 'layouts'
  | 'shelf'
  | `term:${number}:${number}`
  | `${'alias' | 'draft' | 'remarks' | 'skills' | 'unsaved' | 'split' | 'pane' | 'documents' | 'area' | 'notes'}:${number}`
export function openPreferences(store: Storage) {
  if (!store.getItem('preferences.version')) {
    for (const key of ['widths', 'options']) {
      const previous = store.getItem(key)
      if (previous)
        try {
          const data = JSON.parse(previous)
          if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error(key)
        } catch {
          store.setItem('backup.' + key, previous)
          store.removeItem(key)
        }
    }
    store.setItem('preferences.version', '1')
  }
  return {
    getItem: (key: Setting) => store.getItem(key),
    setItem: (key: Setting, value: string) => store.setItem(key, value),
    removeItem: (key: Setting) => store.removeItem(key)
  }
}
export const preferencesStore = openPreferences(localStorage)
