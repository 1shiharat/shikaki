import './notes.css'
import { createRoot } from 'react-dom/client'
import { useLook } from '../settings/useLook'
import { Surface } from './surface'
import { useNotes } from './bridge'
import { Still } from './still'

const hex = (value: unknown, other: string) => {
  const text = String(value)
  return /^#[0-9a-f]{6}$/i.test(text) ? text : other
}
function App() {
  const { theme, reduce: calm } = useLook(true)
  const state = useNotes()
  if (!state) return null
  if (state.mode === 'still') return <Still state={state} />
  return (
    <Surface state={state} inks={{ ink: hex(theme.accent, '#216442'), on: hex(theme.bg, '#ffffff'), calm }} />
  )
}
createRoot(document.getElementById('root')!).render(<App />)
