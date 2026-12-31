import {
  concatTransformationMatrix,
  drawObject,
  Duplex,
  PageSizes,
  PDFDocument,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
  type PDFPage,
} from 'pdf-lib'
import { printPlan, type OrderFile, type Paper, type PrintPlan } from '../model'
import { loadPdf } from '../pdf'

export interface Preparation {
  signal: AbortSignal
  progress: (message: string) => void
}

type Size = [width: number, height: number]
type Sheet = { size: Size; draw: (page: PDFPage) => void }
export type ImageSheet = { size: Size; image: Blob | null }
export type Prepared = { pdf: Blob } | { sheets: ImageSheet[] }

// Follow the orientation of the source and centre it without cropping or stretching.
function layout(paper: Paper, width: number, height: number, photo = false) {
  if (!(width > 0 && height > 0 && Number.isFinite(width + height))) {
    throw new Error('This page has no printable area.')
  }
  const [short, long] = PageSizes[paper]
  const size: Size = width > height ? [long, short] : [short, long]
  const margin = photo ? (10 * 72) / 25.4 : 0
  const scale = Math.min((size[0] - 2 * margin) / width, (size[1] - 2 * margin) / height)
  const w = width * scale
  const h = height * scale
  return { size, scale, box: { width: w, height: h, x: (size[0] - w) / 2, y: (size[1] - h) / 2 } }
}

function* selectedPages(plan: PrintPlan) {
  for (const [first, last] of plan.ranges) {
    for (let page = first; page <= last; page++) yield page
  }
}

// Repeat the complete selection in customer order. Reuse the artwork for every
// copy so five copies of a large scan do not require five separate decodes.
function* collate<T extends { size: Size }>(pages: T[], file: OrderFile, plan: PrintPlan) {
  for (let copy = 0; copy < file.copies; copy++) {
    if (copy && plan.blankBacks) yield { size: pages[pages.length - 1].size, content: null }
    for (const page of pages) yield { size: page.size, content: page }
  }
}

// Keep text and line art sharp for colour PDFs. Forms, annotations and optional
// layers need the PDF renderer so their printable appearance survives the copy.
async function vectorSheets(
  data: Blob,
  output: PDFDocument,
  file: OrderFile,
  plan: PrintPlan,
  { signal, progress }: Preparation,
): Promise<Sheet[] | null> {
  const source = await PDFDocument.load(await data.arrayBuffer(), { updateMetadata: false })
  signal.throwIfAborted()
  if (source.getPageCount() !== file.pageCount || source.catalog.has(PDFName.of('OCProperties')))
    return null
  const pages = Array.from(selectedPages(plan), (n) => source.getPage(n - 1))
  if (pages.some((p) => p.node.Annots()?.size() || !p.node.Contents())) return null
  const boxes = pages.map((page) => {
    const { x, y, width, height } = page.getCropBox()
    const media = page.getMediaBox()
    return {
      left: Math.max(x, media.x),
      bottom: Math.max(y, media.y),
      right: Math.min(x + width, media.x + media.width),
      top: Math.min(y + height, media.y + media.height),
    }
  })
  const artwork = await output.embedPages(pages, boxes)
  const sheets: Sheet[] = []
  for (const [index, art] of artwork.entries()) {
    signal.throwIfAborted()
    progress(`Preparing page ${index + 1} of ${plan.perCopy}…`)
    const { size, box } = layout(file.paperSize, art.width, art.height)
    const rotation = pages[index].getRotation()
    await art.embed()
    sheets.push({
      size,
      draw(page) {
        page.setRotation(rotation)
        page.drawPage(art, box)
      },
    })
  }
  return sheets
}

// Render one source page at a time. Aim for 300 dpi, keeping each working
// canvas within 14 megapixels even on larger sheets and small devices.
function renderScale(width: number, height: number, scale: number) {
  return Math.min((scale * 300) / 72, Math.sqrt(14_000_000 / (width * height)))
}

type SaveRaster = (
  canvas: HTMLCanvasElement,
  size: Size,
  box: ReturnType<typeof layout>['box'],
) => Promise<void>

async function renderSheets(
  data: Blob,
  file: OrderFile,
  plan: PrintPlan,
  { signal, progress }: Preparation,
  save: SaveRaster,
) {
  const canvas = document.createElement('canvas')
  try {
    if (file.contentType !== 'application/pdf') {
      const img = new Image()
      img.src = URL.createObjectURL(data)
      try {
        await img.decode()
        signal.throwIfAborted()
        const { naturalWidth: w, naturalHeight: h } = img
        const { size, scale, box } = layout(file.paperSize, w, h, true)
        const ratio = Math.min(1, renderScale(w, h, scale))
        canvas.width = Math.ceil(w * ratio)
        canvas.height = Math.ceil(h * ratio)
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        await save(canvas, size, box)
      } finally {
        URL.revokeObjectURL(img.src)
      }
      return
    }
    const task = await loadPdf(data)
    let stopping: Promise<void> | undefined
    const stop = () => {
      stopping = task.destroy()
    }
    signal.addEventListener('abort', stop, { once: true })
    try {
      signal.throwIfAborted()
      const source = await task.promise
      if (source.numPages !== file.pageCount)
        throw new Error('The PDF page count changed. Refresh the order before printing.')
      let index = 0
      for (const n of selectedPages(plan)) {
        signal.throwIfAborted()
        progress(`Preparing page ${++index} of ${plan.perCopy}…`)
        const page = await source.getPage(n)
        const { width, height } = page.getViewport({ scale: 1 })
        const { size, box, scale } = layout(file.paperSize, width, height)
        const viewport = page.getViewport({ scale: renderScale(width, height, scale) })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        await page.render({ canvas, viewport, intent: 'print', background: '#fff' }).promise
        signal.throwIfAborted()
        await save(canvas, size, box)
        page.cleanup()
      }
    } finally {
      signal.removeEventListener('abort', stop)
      await (stopping ?? task.destroy())
    }
  } finally {
    canvas.width = canvas.height = 0
  }
}

function encodedImage(canvas: HTMLCanvasElement, type: 'image/jpeg' | 'image/png') {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error('Couldn’t prepare this image for printing. Try again.'))
      },
      type,
      0.97,
    )
  })
}

// Use a single-channel, lossless PDF image for B&W. The source file and
// customer thumbnail stay untouched, even if the print dialog is cancelled.
function greyscale(canvas: HTMLCanvasElement, paint: boolean) {
  const ctx = canvas.getContext('2d')!
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const rgb = pixels.data
  const grey = new Uint8Array(canvas.width * canvas.height)
  for (let i = 0, p = 0; i < rgb.length; i += 4, p++) {
    const value = (77 * rgb[i] + 150 * rgb[i + 1] + 29 * rgb[i + 2] + 128) >> 8
    grey[p] = value
    if (paint) rgb[i] = rgb[i + 1] = rgb[i + 2] = value
  }
  if (paint) ctx.putImageData(pixels, 0, 0)
  return grey
}

async function greyImage(output: PDFDocument, canvas: HTMLCanvasElement) {
  const bytes = greyscale(canvas, false)
  const metadata = {
    Type: 'XObject',
    Subtype: 'Image',
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
    Width: canvas.width,
    Height: canvas.height,
  }
  const ctx = output.context
  if (typeof CompressionStream === 'undefined')
    return ctx.register(ctx.flateStream(bytes, metadata))
  const compressed = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  const buffer = await new Response(compressed).arrayBuffer()
  return ctx.register(ctx.stream(new Uint8Array(buffer), { ...metadata, Filter: 'FlateDecode' }))
}

export async function preparePrint(
  data: Blob,
  file: OrderFile,
  options: Preparation,
): Promise<Prepared> {
  const { signal, progress } = options
  signal.throwIfAborted()
  const plan = printPlan(file)
  if (!plan)
    throw new Error(
      'The print instructions are invalid. Refresh this order and check the settings.',
    )
  const mono = file.colorMode === 'BLACK_AND_WHITE'
  // Browsers without an inline PDF viewer can still print ordinary HTML pages.
  if (navigator.pdfViewerEnabled === false) {
    const pages: ImageSheet[] = []
    await renderSheets(data, file, plan, options, async (canvas, size) => {
      if (mono) greyscale(canvas, true)
      pages.push({ size, image: await encodedImage(canvas, 'image/png') })
    })
    const sheets = Array.from(collate(pages, file, plan), ({ size, content }) => ({
      size,
      image: content?.image ?? null,
    }))
    return { sheets }
  }

  let output = await PDFDocument.create()
  let sheets: Sheet[] | null = null
  if (!mono && file.contentType === 'application/pdf') {
    try {
      sheets = await vectorSheets(data, output, file, plan, options)
    } catch {
      // PDF.js can render some streams that pdf-lib cannot embed directly.
      // Start clean so an incomplete embedding never reaches the printer.
      signal.throwIfAborted()
      output = await PDFDocument.create()
    }
  }
  if (!sheets) {
    const rendered: Sheet[] = []
    await renderSheets(data, file, plan, options, async (canvas, size, box) => {
      if (mono) {
        const ref = await greyImage(output, canvas)
        rendered.push({
          size,
          draw(page) {
            const image = page.node.newXObject('Grey', ref)
            page.pushOperators(
              pushGraphicsState(),
              concatTransformationMatrix(box.width, 0, 0, box.height, box.x, box.y),
              drawObject(image),
              popGraphicsState(),
            )
          },
        })
      } else {
        // Keep sharp edges in PNGs such as scanned forms, charts and QR codes.
        const png = file.contentType === 'image/png'
        const picture = await encodedImage(canvas, png ? 'image/png' : 'image/jpeg')
        const bytes = await picture.arrayBuffer()
        const image = png ? await output.embedPng(bytes) : await output.embedJpg(bytes)
        rendered.push({ size, draw: (page) => page.drawImage(image, box) })
      }
    })
    sheets = rendered
  }

  signal.throwIfAborted()
  progress('Assembling print file…')
  for (const { size, content } of collate(sheets, file, plan)) {
    const assembled = output.getPageCount()
    if (assembled && assembled % 100 === 0) {
      progress(`Assembling page ${assembled} of ${plan.previewPages}…`)
      await new Promise((resolve) => setTimeout(resolve, 0))
      signal.throwIfAborted()
    }
    const page = output.addPage(size)
    content?.draw(page)
  }
  if (output.getPageCount() !== plan.previewPages)
    throw new Error('The print file has the wrong number of pages. Please try again.')

  // These are viewer hints. The prepared pages already include every copy.
  const preferences = output.catalog.getOrCreateViewerPreferences()
  preferences.setNumCopies(1)
  preferences.setPickTrayByPDFSize(true)
  preferences.setDuplex(file.sides === 'DOUBLE' ? Duplex.DuplexFlipLongEdge : Duplex.Simplex)
  output.setTitle(file.name)
  const bytes = await output.save()
  signal.throwIfAborted()
  return { pdf: new Blob([bytes.slice()], { type: 'application/pdf' }) }
}
