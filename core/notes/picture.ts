import { z } from 'zod'
import { arrowHead, type Point } from './draw'

/** Writing on a picture of a page. Spots count from 0 to 1, so that they hold in every size. */
export const stillTools = ['pen', 'mark', 'arrow', 'rect', 'ellipse', 'text'] as const
export type StillTool = (typeof stillTools)[number]
export const stillColors = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#3b82f6',
  '#111827',
  '#ffffff'
] as const
export const stillWidths = [2, 4, 8] as const
export const stillSizes = [14, 18, 24, 32, 48] as const
export const mostShapes = 1000
export const mostStillPoints = 5000
const part = z.number().min(0).max(1)
export const shape = z.strictObject({
  tool: z.enum(stillTools),
  color: z.enum(stillColors),
  width: z.number().min(1).max(40),
  points: z
    .array(z.tuple([part, part]))
    .min(1)
    .max(mostStillPoints),
  text: z.string().max(2000).optional(),
  size: z.number().min(8).max(200).optional()
})
export type Shape = z.infer<typeof shape>
/** As much of a canvas as is needed, so that this can be checked without one. */
export type Sheet = Pick<
  CanvasRenderingContext2D,
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'quadraticCurveTo'
  | 'ellipse'
  | 'strokeRect'
  | 'stroke'
  | 'fillText'
  | 'strokeText'
  | 'save'
  | 'restore'
> & {
  strokeStyle: unknown
  fillStyle: unknown
  lineWidth: number
  lineCap: string
  lineJoin: string
  globalAlpha: number
  font: string
  textBaseline: string
}
function line(sheet: Sheet, points: Point[]) {
  const [first, ...rest] = points
  sheet.moveTo(...first)
  if (!rest.length) sheet.lineTo(first[0] + 0.1, first[1])
  rest.forEach((p, i) => {
    const next = rest[i + 1]
    if (next) sheet.quadraticCurveTo(...p, (p[0] + next[0]) / 2, (p[1] + next[1]) / 2)
    else sheet.lineTo(...p)
  })
  sheet.stroke()
}
/** `by` is how much larger the sheet is than what the person saw. */
export function paint(sheet: Sheet, shapes: Shape[], size: { width: number; height: number }, by = 1) {
  for (const { tool, color, width, points, text = '', size: letters = 18 } of shapes) {
    const placed = points.map(([x, y]): Point => [x * size.width, y * size.height])
    const [[ax, ay]] = placed
    const [bx, by2] = placed[placed.length - 1]
    sheet.save()
    sheet.strokeStyle = sheet.fillStyle = color
    sheet.lineCap = sheet.lineJoin = 'round'
    sheet.lineWidth = width * by * (tool === 'mark' ? 4 : 1)
    if (tool === 'mark') sheet.globalAlpha = 0.35
    sheet.beginPath()
    if (tool === 'pen' || tool === 'mark') line(sheet, placed)
    if (tool === 'rect')
      sheet.strokeRect(Math.min(ax, bx), Math.min(ay, by2), Math.abs(bx - ax), Math.abs(by2 - ay))
    if (tool === 'ellipse') {
      sheet.ellipse(
        (ax + bx) / 2,
        (ay + by2) / 2,
        Math.abs(bx - ax) / 2,
        Math.abs(by2 - ay) / 2,
        0,
        0,
        Math.PI * 2
      )
      sheet.stroke()
    }
    if (tool === 'arrow') {
      const [left, right] = arrowHead([ax, ay], [bx, by2], Math.max(12, width * 4) * by)
      sheet.moveTo(ax, ay)
      sheet.lineTo(bx, by2)
      sheet.moveTo(...left)
      sheet.lineTo(bx, by2)
      sheet.lineTo(...right)
      sheet.stroke()
    }
    if (tool === 'text') {
      sheet.font = `600 ${letters * by}px system-ui, sans-serif`
      sheet.textBaseline = 'top'
      text.split('\n').forEach((row, i) => sheet.fillText(row, ax, ay + i * letters * by * 1.3))
    }
    sheet.restore()
  }
}
