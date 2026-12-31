import { PDFDocument, PDFTextField, PDFCheckBox, degrees, rgb } from 'pdf-lib'
import { encode, withPdf, release, renderPage, inspect, type Job } from './files'
import { surface, finish, paper, archive, type Options } from './outputs'
import { setFormText } from './pdfFormText'

async function load(file: File) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false })
  if (doc.getPageCount() > 500) throw Error('Use a PDF of up to 500 pages.')
  return doc
}
function supported(doc: PDFDocument) {
  const fields = doc
    .getForm()
    .getFields()
    .filter((f) => f instanceof PDFTextField || f instanceof PDFCheckBox)
    .filter((f) => !f.isReadOnly())
  if (!fields.length) throw Error('No editable text fields or checkboxes found.')
  return fields
}
export async function formFields(file: File) {
  return supported(await load(file)).map((f) => ({
    name: f.getName(),
    check: f instanceof PDFCheckBox,
    multiline: f instanceof PDFTextField && f.isMultiline(),
    value: f instanceof PDFCheckBox ? (f.isChecked() ? 'yes' : '') : f.getText() || '',
  }))
}
function indices(input: string, count: number) {
  if (!input?.trim()) return Array.from({ length: count }, (_, i) => i)
  const out: number[] = []
  for (const part of input.split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    if (!m || +m[1] < 1 || +(m[2] || m[1]) > count || +(m[2] || m[1]) < +m[1])
      throw Error('Use page numbers from 1 to ' + count + ', separated by commas or ranges.')
    for (let k = +m[1]; k <= +(m[2] || m[1]); k++) {
      if (out.length >= 500) throw Error('Choose at most 500 pages.')
      out.push(k - 1)
    }
  }
  return out
}
async function readText(file: File, { signal }: Job) {
  return withPdf(file, signal, async (pdf) => {
    const pages: string[] = []
    if (pdf.numPages > 500) throw Error('Use up to 500 pages.')
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted()
      const content = await (await pdf.getPage(n)).getTextContent()
      pages.push(
        content.items
          .map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : ''))
          .join('')
          .trim(),
      )
    }
    if (!pages.some(Boolean)) throw Error('No selectable text found. Use OCR for scans.')
    return pages
  })
}
async function layout(id: string, file: File, o: Options, { signal, report }: Job) {
  return withPdf(file, signal, async (pdf) => {
    const doc = await PDFDocument.create()
    const count = pdf.numPages
    if (count > 60) throw Error('Process up to 60 pages at a time.')
    const list = indices('', count)
    if (id === 'booklet') {
      const n = Math.ceil(count / 4) * 4
      list.length = 0
      for (let i = 0; i < n / 2; i += 2) list.push(n - i - 1, i, i + 1, n - i - 2)
    }
    const per = id === 'booklet' ? 2 : +o.n || 1,
      cols = per === 1 ? 1 : per === 6 ? 3 : 2,
      rows = per / cols
    let [w, h] = paper[o.paper || 'A4']
    if (cols > rows) [w, h] = [h, w]
    const images: Record<string, Uint8Array> = {}
    let tall: CanvasRenderingContext2D | undefined,
      offset = 0,
      total = 0
    if (id === 'long') {
      let height = 0
      for (let n = 1; n <= count; n++) {
        const v = (await pdf.getPage(n)).getViewport({ scale: 1 })
        height += Math.round((900 * v.height) / v.width)
      }
      tall = surface(900, height)
    }
    for (let i = 0; i < list.length; i++) {
      signal.throwIfAborted()
      if (i % per === 0 && ['booklet', 'resizePdf', 'nup'].includes(id)) doc.addPage([w, h])
      const n = list[i] + 1
      if (n > count) continue
      report('Preparing page ' + n + ' of ' + count)
      const page = await pdf.getPage(n),
        v = page.getViewport({ scale: 1 })
      const c = await renderPage(page, 2000, signal)
      try {
        if (tall) {
          const dh = Math.round((900 * v.height) / v.width)
          tall.drawImage(c, 0, offset, 900, dh)
          offset += dh
          continue
        }
        if (id === 'gray') {
          const ctx = c.getContext('2d')!,
            image = ctx.getImageData(0, 0, c.width, c.height),
            d = image.data
          for (let j = 0; j < d.length; j += 4)
            d[j] = d[j + 1] = d[j + 2] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]
          ctx.putImageData(image, 0, 0)
        }
        const blob = await encode(c, id === 'png' ? 'image/png' : 'image/jpeg', 0.93)
        total += blob.size
        if (total > 80000000) throw Error('Output too large. Split the PDF first.')
        if (id === 'png' || id === 'jpg') {
          const name = 'page-' + n + '.' + id
          if (count === 1) return new File([blob], name, { type: blob.type })
          images[name] = new Uint8Array(await blob.arrayBuffer())
          continue
        }
        if (id === 'gray') {
          w = v.width
          h = v.height
          doc.addPage([w, h])
        }
        const target = doc.getPage(doc.getPageCount() - 1)
        const img = await doc.embedJpg(await blob.arrayBuffer()),
          size = img.scaleToFit(w / cols, h / rows)
        target.drawImage(img, {
          ...size,
          x: (((i % cols) + 0.5) * w) / cols - size.width / 2,
          y: h - ((Math.floor((i % per) / cols) + 0.5) * h) / rows - size.height / 2,
        })
      } finally {
        release(c)
        page.cleanup()
      }
    }
    if (tall)
      return new File([await encode(tall.canvas, 'image/png')], 'pages.png', { type: 'image/png' })
    return Object.keys(images).length ? archive(images) : finish(doc)
  })
}
export async function pdfAction(id: string, files: File[], o: Options, job: Job, signature: File) {
  const [file] = files
  if (['text', 'markdown', 'comparePdf'].includes(id)) {
    const a = await readText(file, job)
    if (id === 'comparePdf') {
      const b = await readText(files[1], job)
      const diff = indices('', Math.max(a.length, b.length))
        .filter((i) => a[i] !== b[i])
        .map((i) => i + 1)
      return diff.length
        ? 'Different text on pages ' + diff.join(', ')
        : 'Selectable text matches. Images and layout were not compared.'
    }
    return new File(
      [a.map((s, i) => (id === 'text' ? s : '## Page ' + (i + 1) + '\n\n' + s)).join('\n\n')],
      id === 'text' ? 'document.txt' : 'document.md',
      { type: 'text/plain' },
    )
  }
  if (['jpg', 'png', 'long', 'gray', 'resizePdf', 'booklet', 'nup'].includes(id))
    return layout(id, file, o, job)
  const doc = await load(file),
    pages = doc.getPages(),
    all = doc.getPageIndices(),
    chosen = indices(o.pages, pages.length)
  if (id === 'inspectPdf')
    return [
      doc.getTitle(),
      doc.getAuthor(),
      doc.getSubject(),
      pages.length + ' pages',
      ...pages.map(
        (p, i) =>
          i +
          1 +
          '. ' +
          Math.round((p.getWidth() * 25.4) / 72) +
          ' × ' +
          Math.round((p.getHeight() * 25.4) / 72) +
          ' mm · ' +
          p.getRotation().angle +
          '°',
      ),
    ]
      .filter(Boolean)
      .join('\n')
  if (id === 'split') {
    const out: Record<string, Uint8Array> = {}
    let size = 0
    for (let i = 0; i < pages.length; i += +o.size) {
      job.signal.throwIfAborted()
      const part = await PDFDocument.create()
      for (const p of await part.copyPages(doc, all.slice(i, i + +o.size))) part.addPage(p)
      const buf = await part.save()
      size += buf.length
      if (size > 80000000) throw Error('Choose larger page groups to reduce ZIP size.')
      out['pages-from-' + (i + 1) + '.pdf'] = buf
    }
    return archive(out)
  }
  if (['merge', 'mix', 'organize', 'extract', 'remove', 'odd', 'reverse', 'blank'].includes(id)) {
    const out = await PDFDocument.create()
    const list =
      id === 'reverse'
        ? all.reverse()
        : id === 'remove'
          ? all.filter((i) => !chosen.includes(i))
          : id === 'odd'
            ? all.filter((i) => i % 2 === (o.side === 'Odd' ? 0 : 1))
            : id === 'blank'
              ? all
              : chosen
    const a = await out.copyPages(doc, list)
    const b = id === 'mix' ? await load(files[1]) : undefined
    const alt = b ? await out.copyPages(b, b.getPageIndices()) : []
    for (let i = 0; i < Math.max(a.length, alt.length); i++) {
      if (a[i]) out.addPage(a[i])
      if (alt[i]) out.addPage(alt[i])
      if (id === 'blank' && chosen.includes(i)) out.addPage([a[i].getWidth(), a[i].getHeight()])
    }
    if (id === 'merge')
      for (const f of files.slice(1)) {
        job.signal.throwIfAborted()
        const other = await load(f)
        for (const p of await out.copyPages(other, other.getPageIndices())) out.addPage(p)
      }
    return finish(out)
  }
  if (id === 'flatten') doc.getForm().flatten()
  else if (id === 'fillPdf') {
    for (const [i, f] of supported(doc).entries()) {
      job.signal.throwIfAborted()
      const value = o['f' + i]
      if (f instanceof PDFTextField) await setFormText(f, value ?? '', job.signal)
      else if (value) f.check()
      else f.uncheck()
    }
  } else if (id === 'metadata') {
    if (o.Title) doc.setTitle(o.Title)
    if (o.Author) doc.setAuthor(o.Author)
    if (o.Subject) doc.setSubject(o.Subject)
  } else {
    if (+o.page > pages.length) throw Error('This PDF has ' + pages.length + ' pages.')
    for (const i of new Set(chosen)) {
      if (o.page && i + 1 !== +o.page) continue
      const p = pages[i],
        { width: w, height: h, x, y } = p.getCropBox()
      if (id === 'rotate') p.setRotation(degrees((p.getRotation().angle + +o.turn) % 360))
      else if (id === 'cropPdf') {
        const r = +o.trim / 100
        p.setCropBox(x + w * r, y + h * r, w * (1 - 2 * r), h * (1 - 2 * r))
      } else if (id === 'sign') {
        const type = (await inspect(signature, job.signal)).type
        if (type === 'application/pdf') throw Error('Choose an image for your signature.')
        const img =
          type === 'image/png'
            ? await doc.embedPng(await signature.arrayBuffer())
            : await doc.embedJpg(await signature.arrayBuffer())
        const size = img.scaleToFit((w * +o.width) / 100, h * (1 - +o.y / 100))
        if (size.width + (w * +o.x) / 100 > w)
          throw Error('Reduce the signature width or left offset.')
        p.drawImage(img, { ...size, x: x + (w * +o.x) / 100, y: y + (h * +o.y) / 100 })
      } else {
        const mark = id === 'watermark',
          at = id === 'annotate'
        const text =
          id === 'number'
            ? String(i + 1)
            : id === 'bates'
              ? o.label + String(+o.start + i).padStart(6, '0')
              : o.label
        const left = at ? (w * +o.x) / 100 : mark ? w * 0.1 : 18
        const bottom = at ? (h * +o.y) / 100 : mark ? h * 0.5 : o.where === 'Top' ? h - 26 : 14
        const size = Math.min(mark ? 42 : 12, (w - left) / text.length, h - bottom)
        if (size < 5) throw Error('Use a shorter label or move it away from the edge.')
        p.drawText(text, {
          x: x + left,
          y: y + bottom,
          size,
          color: rgb(0.1, 0.1, 0.1),
          opacity: mark ? 0.28 : 1,
        })
      }
    }
  }
  return finish(doc)
}
