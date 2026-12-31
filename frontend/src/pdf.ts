// Use the same local PDF.js resources for upload previews and print preparation.
// The worker reads the document from memory.
export async function loadPdf(file: Blob, thumbnail = false) {
  const [pdfjs, worker, data] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    file.arrayBuffer(),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const base = new URL(
    import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : '/pdfjs/',
    location.origin,
  )
  return pdfjs.getDocument({
    data,
    useSystemFonts: true,
    cMapUrl: new URL('cmaps/', base).href,
    standardFontDataUrl: new URL('standard_fonts/', base).href,
    wasmUrl: new URL('wasm/', base).href,
    iccUrl: new URL('iccs/', base).href,
    maxImageSize: thumbnail ? 40_000_000 : -1,
  })
}
