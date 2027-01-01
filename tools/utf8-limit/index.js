'use strict'
// Internal build helper for the filename sanitizer. Iterate over Unicode code points.
module.exports = function limitFilename(text, budget) {
  if (typeof text !== 'string' || !Number.isSafeInteger(budget) || budget < 0) throw TypeError('Filename limit')
  let end = 0
  for (const point of text) {
    budget -= Buffer.byteLength(point)
    if (budget < 0) break
    end += point.length
  }
  return text.slice(0, end)
}
