import {
  canvasFor,
  decode,
  drawImage,
  encode,
  jpegWithin,
  release,
  renderPage,
  withPdf,
  type Job,
  type Source,
} from './files'
export type Crop = { left: number; top: number; right: number; bottom: number }
export const full = { left: 0, top: 0, right: 0, bottom: 0 }
export async function raster(source: Source, page: number, rotation: number, signal: AbortSignal) {
  if (source.type === 'application/pdf')
    return withPdf(source.file, signal, async (pdf) =>
      renderPage(await pdf.getPage(page), 2200, signal),
    )
  return drawImage(await decode(source.file, signal), rotation, 4000, false).canvas
}
// Estimate the paper rectangle against the border. Leave uncertain edges for manual cropping.
export function edges(input: HTMLCanvasElement): Crop {
  const scale = 360 / Math.max(input.width, input.height)
  const ctx = canvasFor(input.width * scale, input.height * scale),
    { width: w, height: h } = ctx.canvas
  ctx.drawImage(input, 0, 0, w, h)
  const pixels = ctx.getImageData(0, 0, w, h).data
  release(ctx.canvas)
  const brightness = (x: number, y: number) => {
    const i = 4 * (x + y * w)
    return (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3
  }
  const base = [
    brightness(0, 0),
    brightness(0, h - 1),
    brightness(w - 1, 0),
    brightness(w - 1, h - 1),
  ].sort((a, b) => a - b)[1]
  const cols = new Array(w).fill(0),
    rows = new Array(h).fill(0)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (brightness(x, y) > base + 32) {
        cols[x]++
        rows[y]++
      }
  function span(values: number[], min: number) {
    const first = values.findIndex((n) => n > min),
      last = values.findLastIndex((n) => n > min)
    if (last - first < values.length * 0.3) return [0, 0]
    return [
      Math.max(0, Math.floor((first * 100) / values.length) - 1),
      Math.max(0, Math.floor(((values.length - 1 - last) * 100) / values.length) - 1),
    ]
  }
  const [left, right] = span(cols, h * 0.25),
    [top, bottom] = span(rows, w * 0.25)
  return { left, right, top, bottom }
}
export async function imageOutput(
  input: HTMLCanvasElement,
  crop: Crop,
  width: number,
  height: number,
  png: boolean,
  kb: number,
  signal: AbortSignal,
) {
  const w = (input.width * (100 - crop.left - crop.right)) / 100,
    h = (input.height * (100 - crop.top - crop.bottom)) / 100
  if (w < 1 || h < 1) throw Error('Leave part of the image inside the crop.')
  const targetW = width || Math.round(height ? (w * height) / h : w),
    targetH = height || Math.round(width ? (h * width) / w : h)
  if (
    targetW * targetH > 16000000 ||
    Math.max(targetH, targetW) > 8000 ||
    Math.min(targetH, targetW) < 1
  )
    throw Error('Choose smaller output dimensions, up to 16 megapixels.')
  const ctx = canvasFor(targetW, targetH)
  try {
    if (!png) {
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, targetW, targetH)
    }
    ctx.drawImage(
      input,
      (input.width * crop.left) / 100,
      (input.height * crop.top) / 100,
      w,
      h,
      0,
      0,
      targetW,
      targetH,
    )
    return await (png ? encode(ctx.canvas, 'image/png') : jpegWithin(ctx.canvas, kb * 1024, signal))
  } finally {
    release(ctx.canvas)
  }
}
export async function pdfOutput(files: File[], kb: number, job: Job) {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  async function append(canvas: HTMLCanvasElement, count: number, width: number, height: number) {
    try {
      const jpeg = await jpegWithin(canvas, (kb * 1000) / count, job.signal)
      const img = await doc.embedJpg(await jpeg.arrayBuffer())
      const page = doc.addPage([width, height])
      page.drawImage(img, { x: 0, y: 0, width, height })
    } finally {
      release(canvas)
    }
  }
  if (files.length === 1 && files[0].type === 'application/pdf') {
    await withPdf(files[0], job.signal, async (pdf) => {
      if (pdf.numPages > 100) throw Error('Use up to 100 pages at a time.')
      for (let p = 1; p <= pdf.numPages; p++) {
        job.signal.throwIfAborted()
        job.report('Compressing page ' + p + ' of ' + pdf.numPages)
        const page = await pdf.getPage(p),
          size = page.getViewport({ scale: 1 })
        await append(
          await renderPage(
            page,
            Math.min(2000, Math.max(720, Math.sqrt((kb * 9000) / pdf.numPages))),
            job.signal,
          ),
          pdf.numPages,
          size.width,
          size.height,
        )
        page.cleanup()
      }
    })
  } else
    for (const file of files) {
      const canvas = drawImage(await decode(file, job.signal), 0, 2200).canvas
      const scale = 842 / Math.max(canvas.width, canvas.height)
      await append(canvas, files.length, canvas.width * scale, canvas.height * scale)
    }
  return new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' })
}
export async function readLocal(
  canvas: HTMLCanvasElement,
  language: string,
  { signal, report }: Job,
) {
  const { createWorker, OEM } = await import('tesseract.js')
  signal.throwIfAborted()
  const root = location.origin + '/ocr'
  const worker = await createWorker(language, OEM.LSTM_ONLY, {
    workerPath: root + '/worker.min.js',
    corePath: root,
    langPath: root,
    workerBlobURL: false,
    cacheMethod: 'none',
    logger: (m) => report(m.status + ' · ' + Math.round(m.progress * 100) + '%'),
  })
  const stop = () => void worker.terminate()
  signal.addEventListener('abort', stop, { once: true })
  try {
    signal.throwIfAborted()
    return (await worker.recognize(canvas)).data.text
  } finally {
    signal.removeEventListener('abort', stop)
    await worker.terminate()
  }
}
