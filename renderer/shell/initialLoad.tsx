import { useEffect, useState } from 'react'
import { CloudOff, RotateCw } from 'lucide-react'
import { tr } from '../i18n'

/** Says that something could not be read, never that there is nothing, and offers another try. */
export const LoadFailed = ({ retry }: { retry: () => void }) => (
  <>
    <CloudOff />
    <p>{tr('readFailed')}</p>
    <button data-id="retryRead" onClick={retry}>
      <RotateCw />
      {tr('tryAgain')}
    </button>
  </>
)
// Retry reads only. A failed mutation may have reached the server.
export function useInitialLoad<T>(read: () => Promise<T | undefined>, scope: string | number) {
  const [data, setData] = useState<T>()
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setData(undefined)
    setFailed(false)
    void read().then(
      (result) => {
        if (!active) return
        setFailed(result === undefined)
        setData(result)
      },
      () => {
        if (active) setFailed(true)
      }
    )
    return () => {
      active = false
    }
  }, [scope, attempt])
  const placeholder = (
    <div className="loadState" role="status">
      {failed ? (
        <LoadFailed retry={() => setAttempt((n) => n + 1)} />
      ) : (
        <>
          <i className="spinner" />
          <span className="sr">{tr('loading')}</span>
        </>
      )}
    </div>
  )
  return { data, setData, placeholder }
}
