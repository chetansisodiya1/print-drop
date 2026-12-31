import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Expand, Minus, Plus } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { Dialog } from '../components/common'
import { fileMeta, type DraftFile } from '../model'
import { loadPdf } from '../pdf'
import { release, renderPage } from '../tools/files'

function Sheet({
  pdf,
  page,
  size,
  fallback,
}: {
  pdf: PDFDocumentProxy
  page: number
  size: number
  fallback?: string
}) {
  const target = useRef<HTMLSpanElement>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    const el = target.current!
    const controller = new AbortController()
    const { signal } = controller
    let canvas: HTMLCanvasElement | undefined
    setError(false)
    void pdf
      .getPage(page)
      .then(async (selected) => {
        signal.throwIfAborted()
        const result = await renderPage(selected, size, signal)
        if (signal.aborted) {
          release(result)
          return
        }
        canvas = result
        el.replaceChildren(result)
      })
      .catch(() => {
        if (!signal.aborted) setError(true)
      })
    return () => {
      controller.abort()
      if (canvas) release(canvas)
      el.replaceChildren()
    }
  }, [pdf, page, size])
  return (
    <>
      <span ref={target} className="sheet-image" />
      {error &&
        (fallback ? (
          <img alt="" src={fallback} />
        ) : (
          <small>{size > 300 ? 'Preview unavailable' : page}</small>
        ))}
    </>
  )
}

// The draft stays on this device. Keep only the current page and a short strip of
// small thumbnails mounted, even for documents with hundreds of pages.
export function DocumentPreview({ draft }: { draft: DraftFile }) {
  const { file, name, contentType, pageCount, thumbnail } = draft
  const [page, setPage] = useState(1)
  const [large, enlarge] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [photo, setPhoto] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (contentType !== 'application/pdf') {
      const url = URL.createObjectURL(file)
      setPhoto(url)
      return () => URL.revokeObjectURL(url)
    }
    let active = true
    const task = loadPdf(file, true)
    void task
      .then((t) => t.promise)
      .then((document) => {
        if (active) setPdf(document)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      void task.then((t) => t.destroy()).catch(() => {})
    }
  }, [file, contentType])
  const first = Math.max(1, Math.min(page - 4, pageCount - 8))
  const strip = Array.from({ length: Math.min(pageCount, 9) }, (_, i) => first + i)
  const navigation = pdf && pageCount > 1 && (
    <>
      <button
        type="button"
        className="iconbtn page-back"
        aria-label="Previous page"
        disabled={page === 1}
        onClick={() => setPage(page - 1)}
      >
        <ChevronLeft size={19} />
      </button>
      <button
        type="button"
        className="iconbtn page-forward"
        aria-label="Next page"
        disabled={page === pageCount}
        onClick={() => setPage(page + 1)}
      >
        <ChevronRight size={19} />
      </button>
    </>
  )
  const position = (
    <span className="preview-position" aria-live="polite">
      Page <b>{page}</b> of {pageCount}
    </span>
  )
  const content = (size: number) => (
    <span role="img" className="full-page" aria-label={name + ' · page ' + page}>
      {pdf ? (
        <Sheet pdf={pdf} page={page} size={size} fallback={page === 1 ? thumbnail : undefined} />
      ) : photo || thumbnail ? (
        <img src={photo || thumbnail} alt="" />
      ) : (
        <small>{failed ? 'Preview unavailable' : 'Preparing preview…'}</small>
      )}
    </span>
  )
  return (
    <section className="document-preview" aria-label="File preview">
      <div className="preview-name">
        <b className="trunc">{name}</b>
        <span>{fileMeta(draft)}</span>
      </div>
      <div className="preview-stage">
        {content(1050)}
        {navigation}
      </div>
      {pdf && pageCount > 1 && (
        <div className="page-strip" aria-label="Choose a page">
          {strip.map((n) => (
            <button
              key={n}
              type="button"
              aria-current={n === page ? 'page' : undefined}
              aria-label={'Show page ' + n}
              className={
                n === page - 1 || (page === 1 && n === 3)
                  ? 'fan-left'
                  : n === page + 1 || (page === pageCount && n === pageCount - 2)
                    ? 'fan-right'
                    : ''
              }
              onClick={() => setPage(n)}
            >
              <Sheet pdf={pdf} page={n} size={152} />
            </button>
          ))}
        </div>
      )}
      <div className="preview-footer">
        {failed ? <small>Only the cover preview is available.</small> : position}
        <button
          className="iconbtn"
          type="button"
          aria-label="Expand preview"
          onClick={() => enlarge(true)}
        >
          <Expand size={17} />
        </button>
      </div>
      {large && (
        <Dialog
          title={name}
          className="large-preview"
          close={() => {
            enlarge(false)
            setZoom(false)
          }}
        >
          <div className={'preview-scroll' + (zoom ? ' zoomed' : '')}>
            {content(zoom ? 2200 : 1350)}
          </div>
          <div className="preview-controls">
            {navigation}
            {position}
            <button type="button" className="btn outline small" onClick={() => setZoom(!zoom)}>
              {zoom ? <Minus size={16} /> : <Plus size={16} />}
              {zoom ? 'Fit' : 'Zoom'}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
