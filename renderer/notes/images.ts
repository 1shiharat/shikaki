import { toast } from './toast'
import { tr } from '../i18n'

const longest = 1568
const known = /^image\/(?:png|jpeg|webp|gif|avif)$/
/** Pictures in the size and the kind that every AI takes. */
async function fitted(file: File) {
  const image = await createImageBitmap(file)
  const by = Math.min(1, longest / Math.max(image.width, image.height))
  const sheet = document.createElement('canvas')
  sheet.width = Math.max(1, Math.round(image.width * by))
  sheet.height = Math.max(1, Math.round(image.height * by))
  sheet.getContext('2d')!.drawImage(image, 0, 0, sheet.width, sheet.height)
  image.close()
  return sheet.toDataURL('image/png')
}
export async function picturesFrom(files: Iterable<File>) {
  const found: string[] = []
  for (const file of files) {
    if (!known.test(file.type)) continue
    try {
      found.push(await fitted(file))
    } catch {
      toast(tr('noteBadPicture'))
    }
  }
  return found
}
