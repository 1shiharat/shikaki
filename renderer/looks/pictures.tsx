import { useEffect, useState } from 'react'
import { ImagePlus } from 'lucide-react'
import { tr } from '../i18n'

const kinds = ['.png', '.jpg', '.jpeg', '.webp', '.gif']
/** Pictures that are in the project already. Others would have to be brought there first. */
export function Pictures({ sid, choose }: { sid: number; choose: (file: string, src: string) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [files, setFiles] = useState<string[]>()
  useEffect(() => {
    if (!open) return
    let live = true
    void Promise.all(kinds.map((x) => window.shikaki.call('lookup', { sid, q: x }).catch(() => []))).then(
      (found) => {
        const names = found.flat().map((x) => x.file)
        if (live) setFiles([...new Set(names.filter((x) => kinds.some((k) => x.toLowerCase().endsWith(k))))])
      }
    )
    return () => {
      live = false
    }
  }, [open, sid])
  const shown = files?.filter((x) => x.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 24)
  return (
    <div className="lookPictures">
      <button data-id="lookPictures" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ImagePlus />
        {tr('lookSwap')}
      </button>
      {open && (
        <>
          <input
            type="search"
            value={q}
            placeholder={tr('searchFiles')}
            aria-label={tr('searchFiles')}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="lookShots">
            {shown?.map((file) => (
              <Shot key={file} {...{ sid, file, choose }} />
            ))}
            {shown && !shown.length && <small>{tr('lookNoPicture')}</small>}
          </div>
        </>
      )}
    </div>
  )
}
function Shot({
  sid,
  file,
  choose
}: {
  sid: number
  file: string
  choose: (file: string, src: string) => void
}) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let live = true
    void window.shikaki
      .call('image', { sid, file })
      .then((x) => live && setSrc(x))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [sid, file])
  return (
    <button title={file} disabled={!src} onClick={() => choose(file, src)}>
      {src && <img src={src} alt="" />}
      <small className="clip">{file.split('/').pop()}</small>
    </button>
  )
}
