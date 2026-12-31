import { formats, MB, randomId, type DraftFile, type Media, type Shop } from '../model'
import { loadPdf } from '../pdf'

function makeThumbnail(source: CanvasImageSource, w: number, h: number) {
  const el = document.createElement('canvas')
  el.width = 112
  el.height = 144
  const context = el.getContext('2d')
  if (!context) return undefined
  context.fillStyle = '#fff'
  context.fillRect(0, 0, 112, 144)
  const scale = Math.min(112 / w, 144 / h)
  context.drawImage(source, (112 - w * scale) / 2, (144 - h * scale) / 2, w * scale, h * scale)
  return el.toDataURL('image/jpeg', 0.84)
}

async function pdfInfo(file: File) {
  const loading = await loadPdf(file, true)
  try {
    const pdf = await loading.promise
    if (!pdf.numPages) throw Error()
    let thumbnail: string | undefined
    try {
      const page = await pdf.getPage(1)
      const size = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: Math.min(140 / size.width, 180 / size.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      thumbnail = makeThumbnail(canvas, canvas.width, canvas.height)
    } catch {
      // A missing embedded font or unsupported preview must not discard a readable PDF.
    }
    return { pageCount: pdf.numPages, thumbnail }
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException')
      throw new Error('This PDF is locked. Choose a copy without a password.')
    throw new Error('We couldn’t open this PDF. Export it as a new PDF and try again.')
  } finally {
    await loading.destroy()
  }
}

async function imageInfo(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (!image.naturalWidth) throw Error()
    return {
      pageCount: 1,
      thumbnail: makeThumbnail(image, image.naturalWidth, image.naturalHeight),
    }
  } catch {
    throw new Error('This image couldn’t be read. Choose another JPG or PNG.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function identify(blob: Blob): Promise<Media | undefined> {
  const data = new Uint8Array(await blob.slice(0, 1024).arrayBuffer())
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => data[i] === b)) return 'image/png'
  if (new TextDecoder().decode(data).includes('%PDF-')) return 'application/pdf'
}

export async function prepareFile(file: File, shop: Pick<Shop,'colour'|'sizes'|'maxFileMB'>): Promise<DraftFile> {
  if (!file.size) throw new Error('This file is empty. Choose a file with content.')
  if (file.size > shop.maxFileMB * MB)
    throw new Error(`This file exceeds the ${shop.maxFileMB} MB limit. Choose a smaller copy.`)
  const media = await identify(file)
  if (!media || (file.type && formats.includes(file.type as Media) && media !== file.type))
    throw new Error('Choose a valid PDF, JPG or PNG file.')
  const info = media === 'application/pdf' ? await pdfInfo(file) : await imageInfo(file)
  return {
    id: randomId(),
    file,
    name: file.name,
    contentType: media,
    sizeBytes: file.size,
    ...info,
    copies: 1,
    custom: false,
    pageRange: '',
    paperSize: shop.sizes[0],
    sides: 'SINGLE',
    colorMode: shop.colour && media !== 'application/pdf' ? 'COLOUR' : 'BLACK_AND_WHITE',
  }
}

export async function verifyPrintBlob(data: Blob, file: { contentType: Media; sizeBytes: number }) {
  if (data.size !== file.sizeBytes || (await identify(data)) !== file.contentType)
    throw new Error('This file is incomplete or has changed. Refresh the order and try again.')
  return data.slice(0, data.size, file.contentType)
}
