type Entry = {
  file: string
  original?: string
  code: string
  added?: number | null
  removed?: number | null
}
/** State, name and folder of a changed file. The name keeps its place, the folder gives way first. */
export function ChangedFile({ file, code, original }: Entry) {
  const parts = file.split('/')
  const name = parts.pop()
  return (
    <>
      <b className="fileCode" data-code={code}>
        {code === '?' ? 'A' : code}
      </b>
      <span className="fileName">{name}</span>
      <small className="clip">{original ? '← ' + original : parts.join('/')}</small>
    </>
  )
}
export function Counts({ added, removed }: Pick<Entry, 'added' | 'removed'>) {
  return (
    <>
      {!!added && <span className="added">+{added}</span>}
      {!!removed && <span className="removed">−{removed}</span>}
    </>
  )
}
