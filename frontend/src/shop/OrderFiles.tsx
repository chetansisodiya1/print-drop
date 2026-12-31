import { useState, type ReactNode } from 'react'
import {
  BookOpen,
  Copy,
  Droplet,
  Eye,
  FileText,
  Info,
  PanelsTopLeft,
  Printer,
  LoaderCircle,
} from 'lucide-react'
import { Alert, Dialog, FileHeader, Thumb } from '../components/common'
import { fileOptions, plural, printPlan, type Job, type OrderFile } from '../model'
import { Preview } from '../tools/controls'
import type { Source } from '../tools/files'
import { money } from '../payments/PaymentPanel'

export function FilePreview({ source, close }: { source: Source; close: () => void }) {
  const [page, change] = useState(1)
  return (
    <Dialog className="dt-dialog order-preview" title={source.file.name} close={close}>
      <Preview label="Document preview" source={source} page={page} change={change}>
        <span>
          Original file ·{' '}
          {source.type === 'application/pdf' ? plural(source.pages, 'page') : 'Image'}
        </span>
      </Preview>
    </Dialog>
  )
}

function Specs({ file }: { file: OrderFile }) {
  return (
    <dl className="specgrid">
      <div>
        <dt>
          <FileText size={14} />
          Pages
        </dt>
        <dd>{file.pageRange || (file.pageCount > 1 ? 'All ' + file.pageCount : '1')}</dd>
      </div>
      <div>
        <dt>
          <Copy size={14} />
          Copies
        </dt>
        <dd>{file.copies}</dd>
      </div>
      <div>
        <dt>
          <PanelsTopLeft size={14} />
          Paper
        </dt>
        <dd>{file.paperSize}</dd>
      </div>
      <div>
        <dt>
          <Droplet size={14} />
          Ink
        </dt>
        <dd>
          <i className={file.colorMode === 'COLOUR' ? 'colour-dot' : 'bw-dot'} />
          {file.colorMode === 'COLOUR' ? 'Colour' : 'B&W'}
        </dd>
      </div>
      <div>
        <dt>
          <BookOpen size={14} />
          Sides
        </dt>
        <dd>{file.sides === 'DOUBLE' ? 'Double-sided' : 'Single-sided'}</dd>
      </div>
      <div className="sheet-total">
        <dt>
          <Copy size={14} />
          Sheets
        </dt>
        <dd>{printPlan(file)?.sheets ?? '—'}</dd>
      </div>
    </dl>
  )
}

type Actions = {
  job: Job
  canPrint: boolean
  disabled: boolean
  busy: string
  open: (file: OrderFile, preview: boolean) => void
  available: (id: string) => boolean
  progress: (file: OrderFile) => ReactNode
  next: ReactNode
}
export function OrderFiles({
  job,
  canPrint,
  disabled,
  busy,
  open,
  available,
  progress,
  next,
}: Actions) {
  const multi = job.files.length > 1
  const quote = job.quote?.revised ?? job.quote?.estimate
  const plans = job.files.filter((f) => available(f.id)).map(printPlan)
  const sheets = plans.reduce((n, p) => n + (p?.sheets ?? 0), 0)
  const preview = plans.reduce((n, p) => n + (p?.previewPages ?? 0), 0)
  const pages = plans.reduce((n, p) => n + (p?.pages ?? 0), 0)
  const blanks = preview - pages

  function actions(file: OrderFile, view: boolean) {
    if (!canPrint || !available(file.id)) return null
    const loading = busy === (view ? 'preview-' : '') + file.id
    const subdued = multi || view || job.status === 'PRINTING'
    const Icon = loading ? LoaderCircle : view ? Eye : Printer
    return (
      <button
        type="button"
        className={
          'btn ' +
          (subdued ? 'outline' : 'primary') +
          (view || multi ? ' small' : '') +
          (view ? ' preview-trigger' : ' print-trigger')
        }
        aria-label={(view ? 'Preview ' : 'Print ') + file.name}
        aria-haspopup={view || job.status === 'SUBMITTED' ? 'dialog' : undefined}
        title={(view ? 'Preview ' : 'Print ') + file.name}
        disabled={disabled || !printPlan(file)}
        onClick={() => open(file, view)}
      >
        <Icon size={view || multi ? 16 : 18} className={loading ? 'spin' : ''} />
        <span>
          {loading
            ? 'Preparing…'
            : view
              ? 'Preview'
              : multi
                ? 'Print'
                : job.status === 'SUBMITTED'
                  ? 'Accept & print'
                  : job.status === 'PRINTING'
                    ? 'Print again'
                    : 'Print file'}
        </span>
      </button>
    )
  }
  return (
    <>
      <div className={'order-files' + (multi ? ' multiple' : '')}>
        {job.files.map((file) => {
          const price =
            quote?.priced &&
            quote.lines.find((l) => l.id?.startsWith('print-') && l.files?.includes(file.id))
          const extras = quote?.lines.filter(
            (l) => l.available && !l.id?.startsWith('print-') && l.files?.includes(file.id),
          )
          return (
            <article key={file.id} className="job-file">
              {multi ? (
                <div className="multi-file">
                  <Thumb file={file} />
                  <div className="grow">
                    <h3 className="filename">{file.name}</h3>
                    <p>
                      {file.contentType === 'application/pdf' && !file.pageRange
                        ? plural(file.pageCount, 'page') + ' · '
                        : ''}
                      {fileOptions(file)}
                    </p>
                  </div>
                  {price && price.available && <b>{money(price.amount)}</b>}
                  <div className="multi-actions">
                    {actions(file, true)}
                    {actions(file, false)}
                  </div>
                </div>
              ) : (
                <>
                  <FileHeader file={file}>{actions(file, true)}</FileHeader>
                  <Specs file={file} />
                </>
              )}
              {extras?.map((item) => (
                <span key={item.id} className="order-extra">
                  {item.label} × {item.quantity}
                </span>
              ))}
              {!available(file.id) && <strong className="error">Unavailable</strong>}
              {job.deletedAt && <small>Files removed</small>}
              {multi && progress(file)}
            </article>
          )
        })}
      </div>
      {plans.includes(null) && (
        <Alert>Invalid print settings. Refresh the order before printing.</Alert>
      )}
      <div className="order-actions">
        {pages > 0 && (
          <div>
            <div className="print-count">
              <strong>{pages.toLocaleString('en-IN')}</strong> printed{' '}
              {pages === 1 ? 'page' : 'pages'}
              <span> · {plural(sheets, 'sheet')}</span>
            </div>
            {blanks > 0 && (
              <small className="print-summary">
                {plural(preview, 'page')} in preview · {plural(sheets, 'sheet')}
                <span>Includes {plural(blanks, 'blank back')} between copies.</span>
              </small>
            )}
          </div>
        )}
        <div className="order-buttons">
          {!multi && actions(job.files[0], false)}
          {next}
        </div>
      </div>
      {!multi && progress(job.files[0])}
      {canPrint && (
        <div className="print-guide">
          <Info size={16} />
          <span>
            In the print dialog, select <strong>All pages</strong> and <strong>1 copy</strong>.
          </span>
        </div>
      )}
    </>
  )
}
