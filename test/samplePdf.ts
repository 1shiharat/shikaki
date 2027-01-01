/** A page whose characters are only named by a table for Japanese, without the words themselves. */
function pdf(hex: string) {
  const stream = `BT /F1 12 Tf 50 700 Td <${hex}> Tj ET`
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${stream.length}>>stream\n${stream}\nendstream`,
    '<</Type/Font/Subtype/Type0/BaseFont/Example/Encoding/90ms-RKSJ-H/DescendantFonts[6 0 R]>>',
    '<</Type/Font/Subtype/CIDFontType0/BaseFont/Example/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 2>>/FontDescriptor 7 0 R/DW 1000>>',
    '<</Type/FontDescriptor/FontName/Example/Flags 4/FontBBox[0 0 1000 1000]/ItalicAngle 0/Ascent 800/Descent -200/StemV 80>>'
  ]
  return Buffer.from(
    '%PDF-1.4\n' +
      objects.map((x, i) => `${i + 1} 0 obj${x}endobj\n`).join('') +
      'trailer<</Root 1 0 R/Size 8>>\n%%EOF'
  )
}
module.exports = { pdf }
