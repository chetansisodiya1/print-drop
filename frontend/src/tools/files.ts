import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { MB, type Media } from '../model'
import { loadPdf } from '../pdf'

export type Job = { signal: AbortSignal; report: (message: string) => void }
export type ImageType = Exclude<Media, 'application/pdf'>
export type Size = { width: number; height: number }
export type ImageSource = Size & { type: ImageType; file: File }
export type PdfSource = { type: 'application/pdf'; file: File; pages: number }
export type Source = ImageSource | PdfSource

export const imageTypes = 'image/jpeg,image/png'
export const fileTypes = imageTypes + ',application/pdf'
export const inputLimitMB = 20
export const maxKB = inputLimitMB * 1024

export const formatName = (type: Media) =>
  type === 'application/pdf' ? 'PDF' : type === 'image/png' ? 'PNG' : 'JPG'

export function nameFor(file: File, suffix: string, type: Media) {
  const base = file.name
    .replace(/\.[^.]*$/, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .trim()
    .slice(0, 90)
  return (base || 'document') + (suffix ? '-' + suffix : '') + '.' + formatName(type).toLowerCase()
}

export const validNumber = (input: string, max: number) =>
  Number.isInteger(+input) && +input >= 1 && +input <= max

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

export function canvasFor(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This device ran out of space for the preview. Try a smaller image.')
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

export function release(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0
}

export function encode(canvas: HTMLCanvasElement, type: ImageType, quality?: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob?.size && blob.type === type) resolve(blob)
        else reject(new Error('Couldn’t save this image. Reduce its dimensions and try again.'))
      },
      type,
      quality,
    )
  })
}

// Search the browser's encoder using actual bytes. JPEG quality is not a size percentage.
export async function jpegWithin(
  canvas: HTMLCanvasElement,
  limit: number,
  signal: AbortSignal,
  min = 0.08,
  max = 0.96,
) {
  const encodeAt = (quality: number) => {
    signal.throwIfAborted()
    return encode(canvas, 'image/jpeg', quality)
  }
  const best = await encodeAt(max)
  if (best.size <= limit) return best
  let result = await encodeAt(min)
  if (result.size >= limit) return result
  while (max - min > 0.012) {
    const quality = (max + min) / 2
    const blob = await encodeAt(quality)
    if (blob.size <= limit) {
      result = blob
      min = quality
    } else max = quality
  }
  return result
}

export async function decode(file: File, signal: AbortSignal) {
  signal.throwIfAborted()
  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    image.src = url
    await image.decode()
    if (!image.naturalWidth || !image.naturalHeight) throw Error()
  } catch {
    throw new Error('This image couldn’t be read. Choose a different JPG or PNG.')
  } finally {
    URL.revokeObjectURL(url)
  }
  signal.throwIfAborted()
  if (image.naturalWidth * image.naturalHeight > 50_000_000)
    throw new Error('This image is over 50 megapixels. Choose a smaller version.')
  return image
}

// Let the browser apply the camera's EXIF orientation before user rotations.
export function drawImage(
  image: HTMLImageElement,
  rotation: number,
  maxSide: number,
  white = true,
) {
  const { naturalWidth: w, naturalHeight: h } = image
  const scale = Math.min(1, maxSide / Math.max(w, h))
  const turned = rotation % 180 !== 0
  const ctx = canvasFor((turned ? h : w) * scale, (turned ? w : h) * scale)
  const { width, height } = ctx.canvas
  if (white) {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, width, height)
  }
  ctx.translate(width / 2, height / 2)
  ctx.rotate((rotation * Math.PI) / 180)
  const dx = turned ? height : width
  const dy = turned ? width : height
  ctx.drawImage(image, -dx / 2, -dy / 2, dx, dy)
  ctx.resetTransform()
  return ctx
}

export async function withPdf<T>(
  file: Blob,
  signal: AbortSignal,
  use: (pdf: PDFDocumentProxy) => Promise<T>,
) {
  signal.throwIfAborted()
  const loading = await loadPdf(file, true)
  let stopping: Promise<void> | undefined
  const stop = () => {
    stopping = loading.destroy()
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    signal.throwIfAborted()
    const pdf = await loading.promise.catch((error: unknown) => {
      if (error instanceof Error && error.name === 'PasswordException')
        throw new Error('This PDF is locked. Choose a copy without a password.')
      throw new Error('This PDF couldn’t be opened. Export a fresh copy and try again.')
    })
    if (!pdf.numPages) throw new Error('Choose a PDF with at least one page.')
    return await use(pdf)
  } finally {
    signal.removeEventListener('abort', stop)
    await (stopping ?? loading.destroy())
  }
}

export async function renderPage(page: PDFPageProxy, maxSide: number, signal: AbortSignal) {
  const { width, height } = page.getViewport({ scale: 1 })
  if (!(width > 0 && height > 0 && Number.isFinite(width + height)))
    throw new Error('One page has no visible area. Check your PDF and try again.')
  const scale = Math.min(maxSide / Math.max(width, height), Math.sqrt(5_000_000 / (width * height)))
  const viewport = page.getViewport({ scale })
  const { canvas } = canvasFor(viewport.width, viewport.height)
  try {
    await page.render({ canvas, viewport, background: '#fff' }).promise
    signal.throwIfAborted()
    return canvas
  } catch {
    release(canvas)
    throw new Error('A page couldn’t be rendered. Try exporting the original PDF again.')
  }
}

async function identify(file: File): Promise<Media> {
  if (!file.size) throw new Error('This file is empty. Choose a file with content.')
  if (file.size > inputLimitMB * MB)
    throw new Error('Choose a file up to ' + inputLimitMB + ' MB for this tool.')
  const data = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => data[i] === b)) return 'image/png'
  if (new TextDecoder().decode(data).includes('%PDF-')) return 'application/pdf'
  throw new Error('Choose a valid JPG, PNG or PDF. Convert HEIC photos to JPG first.')
}

export async function inspect(file: File, signal: AbortSignal): Promise<Source> {
  const type = await identify(file)
  signal.throwIfAborted()
  const ext = file.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
  const expected = type === 'image/jpeg' ? ['jpeg', 'jpg'] : [formatName(type).toLowerCase()]
  if (
    (ext && !expected.includes(ext)) ||
    (file.type && file.type !== 'application/octet-stream' && file.type !== type)
  )
    throw new Error(
      'The file type doesn’t match its contents. Export a new ' + formatName(type) + ' copy.',
    )
  if (type === 'application/pdf') {
    const pages = await withPdf(file, signal, async (pdf) => pdf.numPages)
    return { file, type, pages }
  }
  const image = await decode(file, signal)
  return { file, type, width: image.naturalWidth, height: image.naturalHeight }
}
