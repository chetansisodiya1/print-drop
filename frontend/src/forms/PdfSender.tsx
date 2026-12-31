import { useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Download,
  FileText,
  FolderOpen,
  Image,
  LoaderCircle,
  Send,
  X,
} from 'lucide-react'
import { uploadAsset, type Claim } from '../api/assets'
import { RequestError } from '../api/types'
import { bytes, plural, randomId } from '../model'
import { Preview, TaskStatus, useJob, useUrl } from '../tools/controls'
import { fileTypes, type PdfSource, type Source } from '../tools/files'
import { FormsBar } from './shared'
import { addSources, collectPdf, pagesOf } from './collectPdf'

type Props = {
  shop: { slug: string; name: string }
  formName?: string
  back?: () => void
  maxMB: number
  disabled?: boolean
  replacement?: boolean
  children?: ReactNode
  onSending?: (sending: boolean) => void
  submit: (pdf: Claim, key: string, signal: AbortSignal) => Promise<void>
}

export function PdfSender({
  shop,
  formName,
  back,
  maxMB,
  children,
  submit,
  disabled,
  replacement,
  onSending,
}: Props) {
  const [sources, change] = useState<Source[]>([])
  const [pdf, setPdf] = useState<PdfSource>()
  const [page, setPage] = useState(1)
  const [permission, agree] = useState(false)
  const files = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLElement>(null)
  const pending = useRef<{ key: string; claim?: Claim }>({ key: randomId() })
  const job = useJob()
  const url = useUrl(pdf?.file)
  const total = sources.reduce((n, s) => n + pagesOf(s), 0)
  const busy = !!job.progress

  function edit(next: Source[]) {
    job.cancel()
    pending.current = { key: randomId() }
    change(next)
    setPdf(undefined)
    setPage(1)
    agree(false)
  }

  function add(input: HTMLInputElement) {
    const selected = Array.from(input.files ?? [])
    input.value = ''
    if (!selected.length || busy) return
    void job.run('Checking files…', (task) => addSources(sources, selected, task), edit)
  }

  function move(index: number, offset: number) {
    const next = [...sources]
    const [file] = next.splice(index, 1)
    next.splice(index + offset, 0, file)
    edit(next)
  }

  function send() {
    if (!pdf || !permission || busy || disabled) return
    onSending?.(true)
    void job
      .run(
        'Uploading PDF…',
        async ({ signal, report }) => {
          const retry = pending.current
          retry.claim ??= await uploadAsset(pdf.file, 'FORM', shop.slug, signal, (p) =>
            report('Uploading PDF · ' + p + '%'),
          )
          signal.throwIfAborted()
          report('Sending PDF…')
          try {
            await submit(retry.claim, retry.key, signal)
          } catch (error) {
            if (error instanceof RequestError && error.status === 410) retry.claim = undefined
            throw error
          }
        },
        () => {},
      )
      .finally(() => onSending?.(false))
  }

  return (
    <section
      ref={panel}
      className="pdf-sender"
      aria-label={replacement ? 'Replacement PDF' : 'Send documents'}
    >
      {back && (
        <>
          <FormsBar
            title={pdf ? 'Review PDF' : 'Send documents'}
            disabled={busy}
            back={pdf ? 'Back to files' : 'Back to checklist'}
            onBack={pdf ? () => edit(sources) : back}
          >
            {pdf && url && (
              <a
                className="iconbtn"
                href={url}
                download={pdf.file.name}
                aria-label="Download combined PDF"
              >
                <Download size={18} />
              </a>
            )}
          </FormsBar>
          <div className="bundle-step">
            <div className="between">
              <b>{pdf ? 'Confirm & send' : 'Arrange pages'}</b>
              <small>Step {pdf ? 3 : 2} of 3</small>
            </div>
            <div className="progress-steps" aria-hidden="true">
              <i className="on" />
              <i className="on" />
              <i className={pdf ? 'on' : ''} />
            </div>
          </div>
        </>
      )}
      {formName && <strong className="bundle-title">{formName}</strong>}
      {!pdf ? (
        <>
          <div className="fa-compact">
            {!formName && (
              <h2>{replacement ? 'Replace the full PDF' : 'Send documents to the shop'}</h2>
            )}
            <p>
              {replacement
                ? 'Include all the pages you want the shop to keep. The new PDF replaces the previous one.'
                : 'Choose a finished PDF or combine photos and PDFs here. Only the final PDF goes to the shop.'}
            </p>
          </div>
          <input
            hidden
            type="file"
            multiple
            aria-label="Choose documents"
            ref={files}
            accept={fileTypes}
            onChange={(e) => add(e.currentTarget)}
          />
          <input
            hidden
            type="file"
            aria-label="Take photo"
            ref={camera}
            accept="image/jpeg,image/png"
            capture="environment"
            onChange={(e) => add(e.currentTarget)}
          />
          <div className="bundle-pickers">
            <button
              type="button"
              className="btn outline"
              disabled={busy}
              onClick={() => files.current?.click()}
            >
              <FolderOpen size={18} />
              {sources.length ? 'Add more files' : 'Choose files'}
            </button>
            <button
              type="button"
              className="btn outline"
              disabled={busy}
              onClick={() => camera.current?.click()}
            >
              <Camera size={18} />
              Take photo
            </button>
          </div>
          <small>PDF, JPG or PNG · Final PDF up to {maxMB} MB</small>
          {sources.length > 0 && (
            <>
              <ol className="bundle-files">
                {sources.map((item, i) => (
                  <li key={i}>
                    <span
                      className={
                        'bundle-type' + (item.type === 'application/pdf' ? '' : ' picture')
                      }
                    >
                      {item.type === 'application/pdf' ? (
                        <FileText size={19} />
                      ) : (
                        <Image size={19} />
                      )}
                    </span>
                    <div className="bundle-name">
                      <b>{item.file.name}</b>
                      <small>
                        {plural(pagesOf(item), 'page')} · {bytes(item.file.size)}
                      </small>
                    </div>
                    <div className="bundle-controls">
                      {sources.length > 1 && (
                        <>
                          <button
                            type="button"
                            className="iconbtn"
                            aria-label={'Move ' + item.file.name + ' up'}
                            disabled={busy || i === 0}
                            onClick={() => move(i, -1)}
                          >
                            <ArrowUp size={16} />
                          </button>
                          <button
                            type="button"
                            className="iconbtn"
                            aria-label={'Move ' + item.file.name + ' down'}
                            disabled={busy || i === sources.length - 1}
                            onClick={() => move(i, 1)}
                          >
                            <ArrowDown size={16} />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="iconbtn danger"
                        aria-label={'Remove ' + item.file.name}
                        disabled={busy}
                        onClick={() => edit(sources.filter((_, n) => n !== i))}
                      >
                        <X size={17} />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
              <small role="status">
                {plural(sources.length, 'file')} · {plural(total, 'page')} in one PDF
              </small>
              {sources.length > 1 && sources.some((s) => s.type === 'application/pdf') && (
                <small className="bundle-warning">
                  Combining files can affect digital signatures and editable fields. Check the
                  preview or send a signed PDF on its own.
                </small>
              )}
            </>
          )}
          <TaskStatus job={job} />
          <button
            className="btn primary full bundle-submit"
            type="button"
            disabled={busy || !sources.length}
            onClick={() =>
              void job.run(
                'Preparing PDF…',
                (task) => collectPdf(sources, maxMB, task),
                (result) => {
                  setPdf(result)
                  requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'start' }))
                },
              )
            }
          >
            <FileText size={17} />
            Review PDF
          </button>
        </>
      ) : (
        <>
          <div className="between">
            <h2>Review your PDF</h2>
            <button
              type="button"
              className="textlink"
              disabled={busy}
              onClick={() => edit(sources)}
            >
              Edit files
            </button>
          </div>
          <Preview source={pdf} page={page} change={setPage} label="Combined PDF preview">
            <b>
              {plural(pdf.pages, 'page')} · {bytes(pdf.file.size)}
            </b>
          </Preview>
          {url && (
            <a className="textlink" href={url} download={pdf.file.name}>
              <Download size={16} />
              Save PDF
            </a>
          )}
          {children && (
            <fieldset className="bundle-fees" disabled={busy}>
              {children}
            </fieldset>
          )}
          <label className="bundle-permission">
            <input
              type="checkbox"
              checked={permission}
              disabled={busy}
              onChange={(e) => agree(e.target.checked)}
            />
            <span>
              I have permission to share these documents with <strong>{shop.name}</strong>.
            </span>
          </label>
          <small>
            Private files are removed after 7 days without an update or 24 hours after closure.
          </small>
          <TaskStatus job={job} canStop={false} />
          <button
            type="button"
            className="btn primary full bundle-submit"
            disabled={!permission || busy || disabled}
            onClick={send}
          >
            {busy ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}
            {busy ? 'Sending…' : replacement ? 'Send replacement PDF' : 'Send PDF to shop'}
          </button>
        </>
      )}
    </section>
  )
}
