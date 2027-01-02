type Option = { value: string; name?: string; help?: string }
/** Some agents name their modes with an address and the word at its end. */
const word = (value: string) =>
  value
    .split('#')
    .pop()!
    .toLowerCase()
    .replace(/[^a-z]/g, '')
const careful = ['acceptedits', 'autoedit']
const loose = ['auto', 'yolo', 'bypasspermissions', 'dontask', 'fullaccess', 'autopilot']
const usual = ['default', 'manual']

/**
 * The modes of an agent, by what they are for. What it asks about is decided in one place, where the
 * person allows things, so those modes are not offered a second time. Planning first is a switch.
 */
export function sortModes(options: Option[]) {
  const pick = (words: string[]) => options.find((x) => words.includes(word(x.value)))?.value
  const gates = [...careful, ...loose]
  const gated = options.some((x) => gates.includes(word(x.value)))
  return {
    plan: pick(['plan']),
    edits: pick(careful),
    asks: gated ? pick(usual) : undefined,
    rest: options.filter((x) => {
      const w = word(x.value)
      return w !== 'plan' && !gates.includes(w) && !(gated && usual.includes(w))
    })
  }
}
/** The mode an agent has to work in, so that it asks about exactly what the person did not allow. */
export function modeFor(
  options: Option[],
  { now, wanted, access }: { now?: string; wanted?: string; access: string }
) {
  const { plan, edits, asks, rest } = sortModes(options)
  if (wanted === 'plan' && plan) return plan
  if (wanted && rest.some((x) => x.value === wanted)) return wanted
  if (access === 'edit' && edits) return edits
  // A conversation that goes on may still plan, or may ask about less than is allowed here.
  const wrong = now === plan || (access === 'edit' && !!now && loose.includes(word(now)))
  return wrong ? (asks ?? rest[0]?.value ?? now) : now
}
