import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { FolderPlus } from 'lucide-react'
import type { Run } from '../../shared/model'
import { tr } from '../i18n'
import { toast } from '../shell/toast'

/** Folders that are dropped on the list go into it. Files are for the conversation, and stay out. */
export function useFolderDrop(inside: RefObject<HTMLElement | null>, run: Run, opened: () => void) {
  const [side, setSide] = useState<HTMLElement>()
  const [over, setOver] = useState(false)
  const now = useRef({ run, opened })
  now.current = { run, opened }
  useEffect(() => {
    const box = inside.current?.closest<HTMLElement>('.sidebar')
    if (!box) return
    setSide(box)
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const above = (e: DragEvent) => {
      // A bot takes a picture for itself.
      if (!files(e) || e.defaultPrevented) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
      setOver(true)
    }
    const away = (e: DragEvent) => {
      if (!(e.relatedTarget instanceof Node) || !box.contains(e.relatedTarget)) setOver(false)
    }
    const drop = async (e: DragEvent) => {
      setOver(false)
      if (!files(e) || e.defaultPrevented) return
      e.preventDefault()
      const folders = [...e.dataTransfer!.items].flatMap((x) => {
        const file = x.webkitGetAsEntry()?.isDirectory ? x.getAsFile() : null
        const place = file && window.shikaki.placeOf(file)
        return place ? [place] : []
      })
      if (!folders.length) return toast(tr('dropFolders'))
      const added = await now.current.run('gather', {
        command: { do: 'dropped', paths: folders.slice(0, 50) }
      })
      if (!added) return
      if (folders.length === 1) now.current.opened()
      else toast(tr('foldersAdded').replace('{n}', String(folders.length)), { kind: 'done' })
    }
    box.addEventListener('dragover', above)
    box.addEventListener('dragleave', away)
    box.addEventListener('drop', drop)
    return () => {
      box.removeEventListener('dragover', above)
      box.removeEventListener('dragleave', away)
      box.removeEventListener('drop', drop)
    }
  }, [])
  return side && over
    ? createPortal(
        <div className="folderDrop" role="status">
          <FolderPlus />
          <b>{tr('dropFolders')}</b>
        </div>,
        side
      )
    : null
}
