import {
  adjustDimsForRotation,
  componentsToColor,
  degrees,
  drawImage,
  drawRectangle,
  PDFName,
  reduceRotation,
  rotateInPlace,
  TextAlignment,
  type PDFTextField,
} from 'pdf-lib'
import { encode, release } from './files'
import { surface } from './outputs'

let hindiFont: FontFace | undefined
async function loadHindiFont() {
  if (hindiFont) return
  const face = new FontFace('PrintDropHindi', 'url(/fonts/noto-sans-devanagari.ttf)')
  try {
    await face.load()
    document.fonts.add(face)
    hindiFont = face
  } catch {
    throw Error('Couldn’t load the Hindi font. Reconnect to PrintDrop and try again.')
  }
}

// The browser shapes the entire line, including conjuncts and pre-base vowel marks.
// Only the widget appearance uses an image. The field value stays editable Unicode.
async function appearance(field: PDFTextField, value: string, signal: AbortSignal) {
  const { doc } = field
  const widgets = field.acroField.getWidgets()
  if (!widgets.length || field.isCombed() || field.isPassword())
    throw Error(
      `“${field.getName()}” needs a standard text box for Hindi. Use a PDF with a regular text field.`,
    )
  await loadHindiFont()
  for (const widget of widgets) {
    signal.throwIfAborted()
    const rect = widget.getRectangle()
    const style = widget.getAppearanceCharacteristics()
    const rotation = reduceRotation(style?.getRotation())
    const { width, height } = adjustDimsForRotation(rect, rotation)
    const border = widget.getBorderStyle()?.getWidth() ?? 0
    const pad = border + 1
    const w = width - pad * 2,
      h = height - pad * 2
    const scale = Math.min(4, 4096 / Math.max(w, h), Math.sqrt(2000000 / (w * h)))
    if (!(w > 0 && h > 0 && Number.isFinite(scale) && scale > 0))
      throw Error(`Check the size of the “${field.getName()}” field in the original PDF.`)
    const ctx = surface(Math.max(1, w * scale), Math.max(1, h * scale))
    try {
      const lines = value.split(/\r\n?|\n/)
      const lineHeight = ctx.canvas.height / lines.length
      ctx.font = '100px PrintDropHindi'
      const widest = lines.reduce((max, line) => Math.max(max, ctx.measureText(line).width), 1)
      const size = Math.min(18 * scale, lineHeight / 1.45, (ctx.canvas.width * 96) / widest)
      if (size < 4 * scale)
        throw Error(
          `The text in “${field.getName()}” won’t fit. Use a larger field or add a line break in a multiline field.`,
        )
      ctx.font = `${size}px PrintDropHindi`
      const align = field.getAlignment()
      ctx.textAlign =
        align === TextAlignment.Center ? 'center' : align === TextAlignment.Right ? 'right' : 'left'
      const x =
        ctx.canvas.width *
        (ctx.textAlign === 'center' ? 0.5 : ctx.textAlign === 'right' ? 0.99 : 0.01)
      const metrics = ctx.measureText('क्षिूँ')
      const baseline = (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2
      const spacing = Math.min(size * 1.45, lineHeight)
      const top = field.isMultiline() ? 0 : (ctx.canvas.height - spacing) / 2
      lines.forEach((line, i) => ctx.fillText(line, x, top + (i + 0.5) * spacing + baseline))
      const png = await encode(ctx.canvas, 'image/png')
      signal.throwIfAborted()
      const image = await doc.embedPng(await png.arrayBuffer())
      await image.embed()
      const axis = { rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0) }
      const stream = doc.context.formXObject(
        [
          ...rotateInPlace({ ...rect, rotation }),
          ...drawRectangle({
            ...axis,
            x: border / 2,
            y: border / 2,
            width: width - border,
            height: height - border,
            borderWidth: border,
            color: componentsToColor(style?.getBackgroundColor()),
            borderColor: componentsToColor(style?.getBorderColor()),
          }),
          ...drawImage('Text', { ...axis, x: pad, y: pad, width: w, height: h }),
        ],
        { BBox: [0, 0, rect.width, rect.height], Resources: { XObject: { Text: image.ref } } },
      )
      widget.setAppearances(doc.context.obj({ N: doc.context.register(stream) }))
    } finally {
      release(ctx.canvas)
    }
  }
  const form = doc.getForm()
  form.markFieldAsClean(field.ref)
  form.acroForm.dict.delete(PDFName.of('NeedAppearances'))
}

export async function setFormText(field: PDFTextField, value: string, signal: AbortSignal) {
  const limit = field.getMaxLength()
  if (limit != null && value.length > limit)
    throw Error(`“${field.getName()}” allows up to ${limit} characters. Check the original form.`)
  const font = field.doc.getForm().getDefaultFont()
  const standard = new Set(font.getCharacterSet())
  let shape = false
  for (const char of value) {
    if (char === '\n' || char === '\r' || standard.has(char.codePointAt(0)!)) continue
    if (!/[\u0900-\u097f\u200c\u200d₹]/u.test(char))
      throw Error(
        `“${field.getName()}” has an unsupported character. Use a PDF editor that supports this script. Your input has been kept.`,
      )
    shape = true
  }
  field.setText(value)
  if (shape) await appearance(field, value, signal)
}
