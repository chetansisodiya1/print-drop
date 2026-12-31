import posterStyle from './poster.css?inline'
import { verifyPrintBlob } from '../customer/documents'
import type { OrderFile } from '../model'
import type { ImageSheet, Preparation } from './preparePrint'

// A printable frame contains only the requested document. Dialog completion is
// deliberately independent of order status, since it also fires on Cancel.
function makeFrame(title: string) {
  const frame = document.createElement('iframe')
  frame.title = title
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText =
    'position:fixed;left:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none'
  return frame
}

function showDialog(frame: HTMLIFrameElement, dispose: () => void) {
  const child = frame.contentWindow
  if (!child) throw new Error('The print preview couldn’t open. Try again.')
  // Some built-in PDF viewers do not emit afterprint.
  const cleanup = window.setTimeout(dispose, 120_000)
  try {
    child.addEventListener(
      'afterprint',
      () => {
        window.clearTimeout(cleanup)
        window.setTimeout(dispose, 1000)
      },
      { once: true },
    )
    child.focus()
    child.print()
  } catch {
    window.clearTimeout(cleanup)
    throw new Error(
      'The browser blocked the print dialog. Allow printing for this site, then try again.',
    )
  }
}

function framePage(title: string) {
  const iframe = makeFrame(title)
  document.body.appendChild(iframe)
  const doc = iframe.contentDocument!
  doc.title = title
  const style = doc.createElement('style')
  // Keep the safe area inside the sheet so the browser has no page margins
  // to fill with the dashboard URL, file name or date.
  style.textContent = `
  @page{margin:0}
  *{box-sizing:border-box}
  body{margin:0;font-family:system-ui,sans-serif;color:#1e2025;text-align:center}
  main{height:100vh;width:100%;padding:10mm;display:flex;align-items:center;justify-content:center;flex-direction:column;break-inside:avoid}
  img{display:block;max-width:100%;max-height:100%;object-fit:contain}
 `
  doc.head.append(style)
  const main = doc.createElement('main')
  doc.body.appendChild(main)
  return { iframe, doc, main }
}

// A receipt gets its own document so browser headers cannot include a private tracking path.
export function printReceipt(shop: string, code: string, lines: string[]) {
  const { iframe, doc, main } = framePage('PrintDrop receipt')
  const remove = () => iframe.remove()
  try {
    main.style.justifyContent = 'flex-start'
    main.style.overflowWrap = 'anywhere'
    for (const text of [shop, 'Receipt · ' + code, ...lines]) {
      const element = doc.createElement(text === shop ? 'h2' : 'p')
      element.textContent = text
      main.append(element)
    }
    showDialog(iframe, remove)
  } catch (error) {
    remove()
    throw error
  }
}

// Print the same public-facing sheet shown in the workspace. The isolated
// frame keeps all other content, including private order metadata, out of print.
export async function printPoster(paper: HTMLDivElement, qr: string, shopName: string) {
  const { iframe, doc, main } = framePage('PrintDrop · ' + shopName)
  const remove = () => iframe.remove()
  try {
    const style = doc.createElement('style')
    style.textContent = posterStyle
    doc.head.append(style)
    const sheet = doc.importNode(paper, true)
    // Cloning a canvas copies its attributes, not the painted QR pixels.
    const code = doc.createElement('img')
    code.src = qr
    const canvas = sheet.querySelector('canvas')
    if (!canvas) throw new Error('Open the shop QR code and try again.')
    canvas.replaceWith(code)
    main.className = 'print-shop-qr'
    main.append(sheet)
    await Promise.all(Array.from(sheet.querySelectorAll('img'), (image) => image.decode()))
    await doc.fonts.ready
    showDialog(iframe, remove)
  } catch (e) {
    remove()
    throw e
  }
}

async function printPDF(pdf: Blob, name: string, signal: AbortSignal) {
  const url = URL.createObjectURL(pdf)
  const frame = makeFrame(name)
  const dispose = () => {
    frame.remove()
    URL.revokeObjectURL(url)
  }
  try {
    await new Promise<void>((resolve, reject) => {
      function finish(error?: Error) {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        frame.onload = frame.onerror = null
        if (error) reject(error)
        else resolve()
      }
      const abort = () => finish(signal.reason)
      const timer = window.setTimeout(
        () => finish(new Error('The print preview took too long to open. Please try again.')),
        35_000,
      )
      signal.addEventListener('abort', abort, { once: true })
      frame.onload = () => finish()
      frame.onerror = () => finish(new Error('The PDF viewer could not open this file.'))
      frame.src = url
      document.body.appendChild(frame)
    })
    signal.throwIfAborted()
    showDialog(frame, dispose)
  } catch (e) {
    dispose()
    throw e
  }
}

async function printSheets(sheets: ImageSheet[], file: OrderFile, signal: AbortSignal) {
  const { iframe, doc, main } = framePage(file.name)
  const urls = new Map<Blob, string>()
  const dispose = () => {
    iframe.remove()
    urls.forEach((url) => URL.revokeObjectURL(url))
    urls.clear()
  }
  try {
    main.remove()
    const style = doc.createElement('style')
    style.textContent = `
      @page { size: ${file.paperSize}; margin: 0 }
      @page wide { size: ${file.paperSize} landscape; margin: 0 }
      main.wide { page: wide }
      main { padding: ${file.contentType === 'application/pdf' ? '0' : '10mm'}; break-after: page }
      main:last-child { break-after: auto }
      main img { width: 100%; height: 100%; object-fit: contain }
    `
    doc.head.append(style)
    const loaded: Promise<void>[] = []
    for (const { size, image } of sheets) {
      const sheet = doc.createElement('main')
      if (size[0] > size[1]) sheet.className = 'wide'
      // 100vh follows the first sheet even when a later page is landscape.
      // Leave one point for paper-size rounding so a sheet never spills over.
      sheet.style.height = size[1] - 1 + 'pt'
      doc.body.append(sheet)
      if (!image) continue
      if (!urls.has(image)) urls.set(image, URL.createObjectURL(image))
      const img = doc.createElement('img')
      img.src = urls.get(image)!
      sheet.append(img)
      loaded.push(img.decode())
    }
    await Promise.all(loaded)
    signal.throwIfAborted()
    showDialog(iframe, dispose)
  } catch (e) {
    dispose()
    throw e
  }
}

export async function printFile(blob: Blob, file: OrderFile, options: Preparation) {
  const data = await verifyPrintBlob(blob, file)
  options.signal.throwIfAborted()
  options.progress('Preparing print file…')
  const { preparePrint } = await import('./preparePrint')
  const prepared = await preparePrint(data, file, options)
  options.signal.throwIfAborted()
  options.progress('Opening print dialog…')
  if ('pdf' in prepared) return printPDF(prepared.pdf, file.name, options.signal)
  return printSheets(prepared.sheets, file, options.signal)
}

// A counter conversion has no order or price. Send the exact preview PDF to
// the native viewer, preserving the original spreadsheet or slide dimensions.
export async function printConvertedPdf(file: File, pages: number, options: Preparation) {
  options.signal.throwIfAborted()
  if (navigator.pdfViewerEnabled !== false) return printPDF(file, file.name, options.signal)
  // The existing HTML fallback fits each page onto A4 while keeping its orientation.
  return printFile(
    file,
    {
      id: 'converted',
      name: file.name,
      sizeBytes: file.size,
      contentType: 'application/pdf',
      pageCount: pages,
      copies: 1,
      pageRange: '',
      paperSize: 'A4',
      sides: 'SINGLE',
      colorMode: 'COLOUR',
    },
    options,
  )
}
