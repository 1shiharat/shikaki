import { nativeImage, type NativeImage } from 'electron'
import type { Box } from '../../core/notes/shape'

const longest = 1568
/** As much as the window may hand on with one picture. */
const largest = 1_900_000
const mostCuts = 20
const mostBytes = 64 * 1024 * 1024
type Kept = { place: string; cut?: string; more: string[]; thumb?: { of: string; src?: string } }

const jpeg = (image: NativeImage, quality: number) =>
  'data:image/jpeg;base64,' + image.toJPEG(quality).toString('base64')
/** Small enough for every AI, and sharp as long as that is possible. */
export function fitted(image: NativeImage, most = longest): string {
  const { width, height } = image.getSize()
  const by = Math.min(1, most / Math.max(width, height, 1))
  const small = by < 1 ? image.resize({ width: Math.max(1, Math.round(width * by)), quality: 'best' }) : image
  const png = small.toPNG()
  if (png.length <= largest) return 'data:image/png;base64,' + png.toString('base64')
  for (const quality of [82, 65, 50]) {
    const src = jpeg(small, quality)
    if (src.length * 0.75 <= largest) return src
  }
  return fitted(image, Math.round(most * 0.7))
}
/** For when many of them have to go together. */
export function lighter(src: string) {
  const image = fromData(src)
  if (!image) return src
  const { width, height } = image.getSize()
  const by = Math.min(1, 1024 / Math.max(width, height))
  const small = jpeg(image.resize({ width: Math.max(1, Math.round(width * by)), quality: 'best' }), 70)
  return small.length < src.length ? small : src
}
export function fromData(src: string) {
  const image = nativeImage.createFromBuffer(Buffer.from(src.slice(src.indexOf(',') + 1), 'base64'))
  return image.isEmpty() ? undefined : image
}
/** `part` counts from 0 to 1, so that it holds for every scale the page is shown in. */
export function cutOut(image: NativeImage, part: Box) {
  const { width, height } = image.getSize()
  const x = Math.max(0, Math.floor(part.x * width))
  const y = Math.max(0, Math.floor(part.y * height))
  const cut = {
    x,
    y,
    width: Math.min(width - x, Math.ceil(part.width * width)),
    height: Math.min(height - y, Math.ceil(part.height * height))
  }
  return cut.width > 0 && cut.height > 0 ? image.crop(cut) : undefined
}
/** Lays one picture over another of the same thing. Both come with their colors multiplied already. */
export function laidOver(under: NativeImage, over: NativeImage) {
  const size = under.getSize()
  const below = under.toBitmap()
  const above = (over.getSize().width === size.width ? over : over.resize(size)).toBitmap()
  for (let i = 0; i + 3 < below.length && i + 3 < above.length; i += 4) {
    const alpha = above[i + 3]
    if (!alpha) continue
    for (let c = i; c < i + 3; c++) below[c] = Math.min(255, above[c] + (below[c] * (255 - alpha)) / 255)
    below[i + 3] = 255
  }
  return nativeImage.createFromBitmap(below, size)
}
function thumbOf(src: string) {
  const image = fromData(src)
  if (!image) return
  const { width, height } = image.getSize()
  const by = Math.min(1, 480 / width, 160 / height)
  const small = image.resize({ width: Math.max(1, Math.round(width * by)), quality: 'good' })
  return 'data:image/jpeg;base64,' + small.toJPEG(75).toString('base64')
}

/**
 * The pictures that belong to notes and to what becomes one. They live as long as the app does and are never
 * written down. Those the person added are only refused, never dropped. Those of the app make room for them.
 */
export function notePictures(most = mostBytes) {
  const kept = new Map<string, Kept>()
  const long = (list: string[]) => list.reduce((n, x) => n + x.length, 0)
  const own = () => [...kept.values()].reduce((n, x) => n + long(x.more), 0)
  function tidy(place: string) {
    const cuts = [...kept.values()].filter((x) => x.place === place && x.cut)
    for (const old of cuts.slice(0, Math.max(0, cuts.length - mostCuts))) old.cut = undefined
    let all = own() + long([...kept.values()].map((x) => x.cut ?? ''))
    for (const old of kept.values()) {
      if (all <= most) break
      all -= old.cut?.length ?? 0
      old.cut = undefined
    }
  }
  return {
    /** Answers whether there was room for them. */
    put(id: string, place: string, more: string[]) {
      const known = kept.get(id)
      if (own() - long(known?.more ?? []) + long(more) > most) return false
      kept.set(id, { place, cut: known?.cut, more })
      tidy(place)
      return true
    },
    /** What the app took of the place a note is about. */
    cut(id: string, place: string, cut: string) {
      kept.set(id, { place, more: kept.get(id)?.more ?? [], cut })
      tidy(place)
    },
    of(id: string) {
      const { cut, more = [] } = kept.get(id) ?? {}
      return { cut, more, all: [...(cut ? [cut] : []), ...more] }
    },
    thumb(id: string) {
      const one = kept.get(id)
      const first = one?.cut ?? one?.more[0]
      if (!one || !first) return
      if (one.thumb?.of !== first) one.thumb = { of: first, src: thumbOf(first) }
      return one.thumb.src
    },
    drop: (ids: string[]) => ids.forEach((id) => kept.delete(id))
  }
}
export type NotePictures = ReturnType<typeof notePictures>
