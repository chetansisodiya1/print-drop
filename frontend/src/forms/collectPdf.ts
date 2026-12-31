import { MB } from '../model'
import {
  decode,
  drawImage,
  inspect,
  jpegWithin,
  release,
  type Job,
  type PdfSource,
  type Source,
} from '../tools/files'

const mime = 'application/pdf'
const maxFiles = 40
const maxPages = 500

export function pagesOf(source: Source) {
  return source.type === mime ? source.pages : 1
}

// Originals and their filenames stay in this tab. Only the reviewed, generically named PDF is sent.
export async function addSources(existing: Source[], files: File[], { signal, report }: Job) {
  if (files.length + existing.length > maxFiles) throw new Error('Choose up to 40 files at a time.')
  const total = [...existing.map((s) => s.file), ...files].reduce((n, f) => n + f.size, 0)
  if (total > 60 * MB)
    throw new Error('Choose up to 60 MB of source files. Reduce larger scans first.')
  const sources = [...existing]
  for (const [i, file] of files.entries()) {
    signal.throwIfAborted()
    report('Checking file ' + (i + 1) + ' of ' + files.length)
    try {
      const source = await inspect(file, signal)
      sources.push(source)
    } catch (error) {
      throw new Error(
        file.name + ' · ' + (error instanceof Error ? error.message : 'Cannot open this file.'),
      )
    }
  }
  if (sources.reduce((n, s) => n + pagesOf(s), 0) > maxPages) {
    throw new Error('Please choose up to 500 pages.')
  }
  return sources
}

export async function collectPdf(
  sources: Source[],
  maxMB: number,
  { signal, report }: Job,
): Promise<PdfSource> {
  const limit = maxMB * MB
  const output = (blob: Blob, pages: number): PdfSource => {
    if (!blob.size || blob.size > limit) {
      throw new Error(
        'The combined PDF exceeds ' + maxMB + ' MB. Remove duplicate pages or use smaller scans.',
      )
    }
    return { type: mime, pages, file: new File([blob], 'Documents.pdf', { type: mime }) }
  }
  signal.throwIfAborted()
  if (!sources.length) throw new Error('Choose at least one file.')
  if (sources.length === 1 && sources[0].type === mime) {
    // A ready-made PDF can retain its original bytes, including signatures.
    return output(sources[0].file, sources[0].pages)
  }
  const { PDFDocument, PageSizes } = await import('pdf-lib')
  const merged = await PDFDocument.create()
  const pdfBytes = sources.reduce((n, s) => n + (s.type === mime ? s.file.size : 0), 0)
  let room = limit - pdfBytes - 8192
  let photos = sources.filter((s) => s.type !== mime).length
  for (const [i, source] of sources.entries()) {
    signal.throwIfAborted()
    report('Preparing PDF · ' + (i + 1) + ' of ' + sources.length)
    if (source.type === mime) {
      try {
        const pdf = await PDFDocument.load(await source.file.arrayBuffer(), {
          updateMetadata: false,
        })
        const pages = await merged.copyPages(pdf, pdf.getPageIndices())
        for (const page of pages) merged.addPage(page)
      } catch {
        throw new Error(
          'Could not combine ' + source.file.name + '. Export it as an unlocked PDF and try again.',
        )
      }
      continue
    }
    // Decode in sequence to honour camera orientation and avoid keeping several full-size scans in memory.
    const image = await decode(source.file, signal)
    const canvas = drawImage(image, 0, 2400).canvas
    try {
      const jpeg = await jpegWithin(canvas, Math.max(0, room / photos), signal, 0.65, 0.94)
      room -= jpeg.size
      photos--
      const embedded = await merged.embedJpg(await jpeg.arrayBuffer())
      const [w, h] = PageSizes.A4
      const page = merged.addPage(canvas.width > canvas.height ? [h, w] : [w, h])
      const { width, height } = page.getSize()
      const size = embedded.scaleToFit(width - 24, height - 24)
      page.drawImage(embedded, {
        ...size,
        x: (width - size.width) / 2,
        y: (height - size.height) / 2,
      })
    } finally {
      release(canvas)
    }
  }
  signal.throwIfAborted()
  const file = new Blob([new Uint8Array(await merged.save())], { type: mime })
  return output(file, merged.getPageCount())
}
