import { useEffect, useRef, useState } from 'react'
import { FileText, FileSpreadsheet, Presentation, Printer, ShieldCheck, X } from 'lucide-react'
import { convertOffice, request } from '../api/http'
import { useResource } from '../api/useResource'
import { Alert, Busy } from '../components/common'
import { message, RequestError } from '../api/types'
import { MB, bytes } from '../model'
import { Picker, Preview, Result, TaskStatus, useJob } from './controls'
import { inputLimitMB, nameFor, withPdf, type PdfSource } from './files'
import { catalogue } from './catalogue'

const formats = {
  docx: { label: 'Word', icon: FileText, color: 'ice' },
  xlsx: { label: 'Excel', icon: FileSpreadsheet, color: 'mint' },
  pptx: { label: 'PowerPoint', icon: Presentation, color: 'peach' },
}
type Choice = { file: File; format: keyof typeof formats }

async function check(files: File[]): Promise<Choice> {
  if (files.length !== 1) throw Error('Choose one Office file at a time.')
  const file = files[0]
  const format = file.name.split('.').pop()?.toLowerCase()
  if (format !== 'docx' && format !== 'xlsx' && format !== 'pptx')
    throw Error(
      'Choose a DOCX, XLSX or PPTX file. Save older documents in one of these formats first.',
    )
  if (!file.size) throw Error('This file is empty. Choose a file with content.')
  if (file.size > inputLimitMB * MB) throw Error('Choose an Office file up to 20 MB.')
  const prefix = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  if (prefix[0] === 0xd0 && prefix[1] === 0xcf)
    throw Error('Save an unlocked copy without a password before converting.')
  if (![80, 75, 3, 4].every((byte, index) => prefix[index] === byte))
    throw Error('This file doesn’t look like an Office document. Save a fresh copy and try again.')
  return { file, format }
}

export default function OfficePdf({ openText }: { openText: (file?: File) => void }) {
  const availability = useResource('office-pdf', () =>
    request<boolean>('/shop/tools/office-pdf/availability', { timeoutMs: 5_000 }),
  )
  const [choice, choose] = useState<Choice>()
  const [fit, setFit] = useState(false)
  const [pdf, show] = useState<PdfSource>()
  const [page, go] = useState(1)
  const [dragging, drag] = useState(false)
  const [offerText, setOfferText] = useState(false)
  const job = useJob()
  const preview = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!pdf) return
    preview.current?.focus({ preventScroll: true })
    preview.current?.closest('form')?.scrollIntoView({ block: 'start' })
  }, [pdf])

  function reset() {
    job.cancel()
    show(undefined)
    go(1)
  }

  function replace(files?: File[]) {
    reset()
    choose(undefined)
    setFit(false)
    if (files) void job.run('Checking file…', () => check(files), choose)
  }

  function convert() {
    if (!choice || pdf || job.progress || !availability.value || availability.error) return
    const { file, format } = choice
    setOfferText(false)
    void job.run(
      'Converting to PDF…',
      async ({ signal, report }): Promise<PdfSource> => {
        const data = await convertOffice(file, format, fit, signal).catch((error) => {
          if (
            !signal.aborted &&
            (!(error instanceof RequestError) || error.status === 429 || error.status >= 500)
          )
            setOfferText(true)
          throw Error(message(error))
        })
        report('Opening preview…')
        const output = new File([data], nameFor(file, '', 'application/pdf'), {
          type: 'application/pdf',
        })
        const pages = await withPdf(output, signal, async (doc) => doc.numPages)
        return { type: 'application/pdf', file: output, pages }
      },
      show,
    )
  }

  function print() {
    if (!pdf || job.progress) return
    void job.run(
      'Opening print dialog…',
      async ({ signal, report }) => {
        const { printConvertedPdf } = await import('../shop/print')
        await printConvertedPdf(pdf.file, pdf.pages, { signal, progress: report })
      },
      () => {},
    )
  }

  if (!pdf && !choice && !availability.value && availability.pending) {
    return <Busy>Checking the converter…</Busy>
  }
  const offline = !!availability.error || !availability.value
  const info = choice && formats[choice.format]
  return (
    <form
      className={
        'pd-stack pd-card office-tool' +
        (pdf ? ' office-ready' : '') +
        (dragging ? ' office-drag' : '')
      }
      onSubmit={(e) => {
        e.preventDefault()
        convert()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        drag(true)
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
          drag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        drag(false)
        if (e.dataTransfer.files.length) replace(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="pd-stack office-controls">
        {choice && <h2>Source file</h2>}
        <div className={choice ? 'office-selected' : 'office-picker'}>
          {choice && info ? (
            <div className="row grow">
              <span className="office-icon" style={{ background: 'var(--' + info.color + ')' }}>
                <info.icon size={22} />
              </span>
              <div className="grow">
                <strong>{choice.file.name}</strong>
                <small>
                  {info.label} · {bytes(choice.file.size)}
                </small>
              </div>
            </div>
          ) : (
            <>
              <div className="office-formats">
                {Object.entries(formats).map(([ext, { icon: Icon, color }]) => (
                  <span key={ext} style={{ background: 'var(--' + color + ')' }}>
                    <Icon size={22} /> {ext.toUpperCase()}
                  </span>
                ))}
              </div>
              <strong>Choose one document or drop it here</strong>
              <small>Up to {inputLimitMB} MB · No passwords or macros</small>
            </>
          )}
          <div className="dt-actions">
            <Picker
              label={choice ? 'Change file' : 'Choose file'}
              className={choice ? 'btn small outline' : 'btn primary'}
              accept={catalogue.officePdf.accept}
              onPick={replace}
            />
            {choice && (
              <button type="button" className="textlink" onClick={() => replace()}>
                <X size={15} /> Clear
              </button>
            )}
          </div>
        </div>
        {choice?.format === 'xlsx' && (
          <label className="office-fit">
            <input
              type="checkbox"
              checked={fit}
              onChange={(e) => {
                reset()
                setFit(e.target.checked)
              }}
            />
            <span>
              Fit columns to one page wide
              <small>
                Long sheets continue on the next page. Wide sheets may use smaller text.
              </small>
            </span>
          </label>
        )}
        {!pdf && !offline && (
          <div className="office-privacy">
            <ShieldCheck size={18} />
            <small>
              <strong>Convert to PDF</strong> sends a temporary copy to PrintDrop’s private server.
              The copy is deleted after conversion. No order is created.
            </small>
          </div>
        )}
        {!pdf && <TaskStatus job={job} />}
        {!pdf && offline && !job.progress && (
          <Alert retry={availability.reload}>
            {availability.error
              ? message(availability.error)
              : 'Office to PDF is offline. Your file will stay on this device.'}
          </Alert>
        )}
        {choice && !pdf && !job.progress && !offline && (
          <button type="submit" className="btn primary">
            Convert to PDF
          </button>
        )}
        {!pdf && !job.progress && (offline || (choice && job.error && offerText)) && (
          <button type="button" className="btn outline" onClick={() => openText(choice?.file)}>
            Open Office to Printable Text
          </button>
        )}
      </div>
      {pdf && (
        <>
          <div
            className="office-preview"
            tabIndex={-1}
            ref={preview}
            role="region"
            aria-label="Converted document"
          >
            <Preview source={pdf} label="PDF preview" page={page} change={go} />
          </div>
          <div className="pd-stack office-output">
            <div className="between">
              <h2>Converted PDF</h2>
              <span className="tag ok">Ready</span>
            </div>
            <TaskStatus job={job} />
            <Result file={pdf.file} detail={pdf.pages === 1 ? '1 page' : pdf.pages + ' pages'}>
              <button
                type="button"
                className="btn primary"
                disabled={!!job.progress}
                onClick={print}
              >
                <Printer size={16} /> Print PDF
              </button>
            </Result>
            <div className="panel-tip">
              <ShieldCheck size={17} />
              Check fonts and page breaks before printing. The temporary server copy has been
              removed.
            </div>
          </div>
        </>
      )}
    </form>
  )
}
