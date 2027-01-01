import type { Mouth } from './call'
import { preferencesStore } from '../shell/preferences'

export type VoiceSettings = {
  /** The voice chosen for each language. Without one the system decides. */
  voices: { [lang: string]: string }
  rate: number
  silent: boolean
}
export const rates = [0.85, 1, 1.25, 1.5] as const
export function voiceSettings(): VoiceSettings {
  try {
    const saved = JSON.parse(preferencesStore.getItem('talk') ?? '{}') as Partial<VoiceSettings> | null
    return {
      voices: Object.fromEntries(
        Object.entries(saved?.voices ?? {}).filter(([, name]) => typeof name === 'string')
      ),
      rate: rates.find((x) => x === saved?.rate) ?? 1,
      silent: saved?.silent === true
    }
  } catch {
    return { voices: {}, rate: 1, silent: false }
  }
}
export const saveVoice = (next: VoiceSettings) => preferencesStore.setItem('talk', JSON.stringify(next))

// Voices macOS brings for fun or for speed. They sing, whisper or rattle, and nobody looks for them here.
const novelty =
  /^(?:Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Kathy|Ralph|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/
/** The voices on this computer that speak a language, the better ones first. */
export function voicesFor(lang: string) {
  const own = lang.toLowerCase()
  const good = (x: SpeechSynthesisVoice) =>
    /premium/i.test(x.name) ? 2 : /enhanced|拡張/i.test(x.name) ? 1 : 0
  return speechSynthesis
    .getVoices()
    .filter((x) => {
      const spoken = x.lang.toLowerCase().replace('_', '-')
      return (
        x.localService &&
        !novelty.test(x.name) &&
        (own.includes('-') ? spoken === own : spoken.split('-')[0] === own)
      )
    })
    .sort((a, b) => good(b) - good(a) || a.name.localeCompare(b.name))
}
/** Reads with the voices of the system, sentence after sentence. */
export function systemMouth(lang: string, changed: () => void): Mouth {
  // Kept until they are over, because the browser forgets to tell the end of what was collected.
  const waiting = new Set<SpeechSynthesisUtterance>()
  return {
    speak(text) {
      const settings = voiceSettings()
      const line = new SpeechSynthesisUtterance(text)
      const known = voicesFor(lang)
      line.lang = lang
      line.voice =
        known.find((x) => x.voiceURI === settings.voices[lang]) ?? known.find((x) => x.default) ?? null
      line.rate = settings.rate
      line.onend = line.onerror = () => {
        if (waiting.delete(line) && !waiting.size) changed()
      }
      waiting.add(line)
      speechSynthesis.speak(line)
    },
    stop() {
      if (!waiting.size) return
      waiting.clear()
      speechSynthesis.cancel()
    },
    busy: () => waiting.size > 0
  }
}
