/** Everything about a drawn face follows from one number, so that the same bot looks the same everywhere. */
const parts = {
  head: ['round', 'soft', 'egg', 'wide', 'bean', 'dome'],
  top: ['none', 'antenna', 'ears', 'points', 'sprout', 'tuft', 'fins'],
  eyes: ['dots', 'tall', 'wide', 'glasses', 'visor', 'one'],
  mouth: ['smile', 'line', 'small', 'none'],
  mark: ['none', 'cheeks', 'freckles', 'brow']
} as const
export type Face = { [K in keyof typeof parts]: (typeof parts)[K][number] }

/** Small numbers next to each other must not lead to faces that look alike. */
function stream(seed: number) {
  let a = (seed ^ 0x9e3779b9) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (t ^ (t >>> 14)) >>> 0
  }
}
export function faceOf(seed: number): Face {
  const next = stream(seed)
  const pick = <T>(list: readonly T[]) => list[next() % list.length]
  return {
    head: pick(parts.head),
    top: pick(parts.top),
    eyes: pick(parts.eyes),
    mouth: pick(parts.mouth),
    mark: pick(parts.mark)
  }
}
