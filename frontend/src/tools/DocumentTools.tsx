import { Library, useSavedTools } from './Library'
import { catalogue } from './catalogue'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ToolMenu, tools, type Tool, Comparison, fieldNames } from './ToolMenu'
import { ArrowLeft, Clock3, FileSearch, FileUp, ShieldCheck, X } from 'lucide-react'
import { useParams } from 'react-router'
import { downloadAsset, shareScan } from '../api/assets'
import { Copy, Dialog, Logo, Title } from '../components/common'
import { bytes, clockTime, shortDate } from '../model'
import { useAction } from '../payments/PaymentPanel'
import { useShop } from '../shop/context'
import { Picker, Preview, Result, TaskStatus, useJob, RotateButton } from './controls'
import { fileTypes, imageTypes, inspect, nameFor, release, type Source } from './files'
import { edges, full, imageOutput, pdfOutput, raster, readLocal } from './process'

type Props = {
  file?: File
  onFile?: (f: File) => void
  onFields?: (v: Record<string, string>) => void
  maxKB?: number
}
export function Scan() {
  const { token = '' } = useParams()
  return <ScanViewer key={token} token={token} />
}

function ScanViewer({ token }: { token: string }) {
  const job = useJob()
  const [scan, setScan] = useState<Source>()
  function open() {
    void job.run(
      'Opening your scan…',
      async ({ signal }) => {
        const blob = await downloadAsset(
          '/public/scans/' + encodeURIComponent(token) + '/download-link',
          signal,
        )
        // The private link supplies no filename. Preserve the format detected from the file.
        const source = await inspect(new File([blob], 'Scan', { type: blob.type }), signal)
        source.file = new File([blob], nameFor(source.file, '', source.type), { type: source.type })
        return source
      },
      setScan,
    )
  }
  return (
    <main className="private-scan">
      <Title text="Private scan" />
      <div className="scan-card pd-stack">
        <div className="between">
          <Logo />
          <span className="tag ok">
            <ShieldCheck size={15} />
            Private link
          </span>
        </div>
        <div className="between">
          <h1>Your private scan</h1>
          {scan && (
            <button
              type="button"
              className="iconbtn"
              aria-label="Close scan"
              onClick={() => setScan(undefined)}
            >
              <X size={19} />
            </button>
          )}
        </div>
        {scan && (
          <>
            <OutputPreview source={scan} label="Scan preview" />
            <Result
              file={scan.file}
              detail={
                scan.type === 'application/pdf'
                  ? `${scan.pages} ${scan.pages === 1 ? 'page' : 'pages'}`
                  : `${scan.width} × ${scan.height}`
              }
            />
          </>
        )}
        <div className="scan-time">
          <Clock3 size={18} />
          This link expires one hour after sharing. Save a copy before it closes.
        </div>
        <TaskStatus job={job} />
        {!scan && !job.progress && (
          <button className="btn primary" type="button" onClick={open}>
            <FileSearch size={18} />
            Open scan
          </button>
        )}
        <small>Anyone with this link can open the scan. Only share it with people you trust.</small>
      </div>
    </main>
  )
}
const OfficePdf = lazy(() => import('./OfficePdf'))
const Utility = lazy(() => import('./Utility'))
export function DocumentTools() {
  const [id, select] = useState('')
  const [reset, clear] = useState(0)
  const [files, setFiles] = useState<File[]>([])
  const item = catalogue[id] || tools[id as Tool]
  const [recent, saveRecent] = useSavedTools('recent')
  const trigger = useRef<HTMLButtonElement | null>(null)
  function open(key: string) {
    saveRecent([key, ...recent.filter((v) => v !== key)].slice(0, 12))
    select(key)
    window.scrollTo(0, 0)
  }

  return (
    <div className="tools-desk">
      <Title text={item ? item.title : 'Document tools'} />
      <div hidden={!!id}>
        <Library
          recent={recent}
          clearRecent={() => saveRecent([])}
          select={(key, button) => {
            trigger.current = button
            open(key)
          }}
        />
      </div>
      {id && (
        <section className="tool-work pd-stack" key={id + reset}>
          <div className="between tool-navigation">
            <button
              className="textlink"
              type="button"
              onClick={() => {
                setFiles([])
                select('')
                requestAnimationFrame(() => trigger.current?.focus())
              }}
            >
              <ArrowLeft size={16} /> All tools
            </button>
            <button
              className="btn outline small"
              type="button"
              onClick={() => {
                setFiles([])
                clear((index) => index + 1)
                window.scrollTo(0, 0)
              }}
            >
              <X size={16} />
              Clear workspace
            </button>
          </div>
          <div className="dt-title">
            <div className="row">
              <h1>{item.title}</h1>
              {id !== 'officePdf' && (
                <span className="tag ok">
                  <ShieldCheck size={14} />
                  On this device
                </span>
              )}
            </div>
            <p>{item.hint}</p>
          </div>
          {catalogue[id] ? (
            <Suspense fallback="Loading tool…">
              {id === 'officePdf' ? (
                <OfficePdf
                  openText={(file) => {
                    setFiles(file ? [file] : [])
                    open('office')
                  }}
                />
              ) : (
                <Utility id={id} files={files} setFiles={setFiles} />
              )}
            </Suspense>
          ) : (
            <Editor mode={id as Tool} allowShare />
          )}
        </section>
      )}
    </div>
  )
}
export function Workbench(props: Props & { allowShare?: boolean; initial?: Tool }) {
  const [mode, select] = useState<Tool | undefined>(props.initial)
  if (!mode)
    return (
      <>
        <p>What would you like to do?</p>
        <ToolMenu select={select} file={props.file} />
      </>
    )
  return (
    <section className="tool-work pd-stack">
      <button className="textlink" type="button" onClick={() => select(undefined)}>
        <ArrowLeft size={16} /> All tools
      </button>
      <h2>{tools[mode].title}</h2>
      <p>{tools[mode].hint}</p>
      <Editor key={mode} {...props} mode={mode} />
    </section>
  )
}
export function AutoFill({ onFields }: { onFields: NonNullable<Props['onFields']> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="btn outline" type="button" onClick={() => setOpen(true)}>
        Auto-fill from a document
      </button>
      {open && (
        <Dialog title="Auto Form Fill" className="dt-dialog" close={() => setOpen(false)}>
          <Editor
            mode="fill"
            onFields={(fields) => {
              setOpen(false)
              onFields(fields)
            }}
          />
        </Dialog>
      )}
    </>
  )
}
export function FileTools(props: Props) {
  const [open, set] = useState(false)
  return (
    <>
      <button type="button" className="textlink" onClick={() => set(true)}>
        Open document tools
      </button>
      {open && (
        <Dialog className="dt-dialog" title="Document tools" close={() => set(false)}>
          <Workbench
            {...props}
            onFile={(f) => {
              props.onFile?.(f)
              set(false)
            }}
            onFields={
              props.onFields
                ? (values) => {
                    props.onFields?.(values)
                    set(false)
                  }
                : undefined
            }
          />
        </Dialog>
      )}
    </>
  )
}
function Editor({
  mode,
  file,
  onFile,
  onFields,
  maxKB = 20480,
  allowShare = false,
}: Props & { allowShare?: boolean; mode: Tool }) {
  const reading = mode === 'fill' || mode === 'compare'
  const scanning = mode === 'scan'
  const [first, saveFirst] = useState<Record<string, string>>()
  const accept = reading ? fileTypes : mode === 'pdf' ? 'application/pdf' : imageTypes
  const job = useJob(),
    { run } = job
  const [source, set] = useState<Source>(),
    [result, output] = useState<Source>(),
    [pages, add] = useState<File[]>([]),
    [kb, limit] = useState(
      Math.min(maxKB, mode === 'signature' ? 50 : mode === 'photo' ? 100 : 500),
    ),
    [page, go] = useState(1)
  const [rotation, turn] = useState(0),
    [crop, trim] = useState(full),
    [w, width] = useState(0),
    [h, height] = useState(0),
    [png, format] = useState(false)
  const [consent, agree] = useState(false),
    [language, lang] = useState('eng'),
    [text, read] = useState(''),
    [fields, fill] = useState<Record<string, string>>({})
  function pick(f: File) {
    output(undefined)
    set(undefined)
    read('')
    agree(false)
    go(1)
    turn(0)
    trim(full)
    width(0)
    height(0)
    void run(
      'Checking file…',
      async (j) => {
        const value = await inspect(f, j.signal)
        if (!accept.split(',').includes(value.type))
          throw Error(mode === 'pdf' ? 'Choose a PDF.' : 'Choose a JPG or PNG image.')
        return value
      },
      set,
    )
  }
  useEffect(() => {
    if (file) void run('Checking file…', (j) => inspect(file, j.signal), set)
  }, [file, run])
  function pdf(files: File[]) {
    void run(
      'Building PDF…',
      async (j) =>
        inspect(
          new File(
            [await pdfOutput(files, kb, j)],
            nameFor(files[0], 'prepared', 'application/pdf'),
            { type: 'application/pdf' },
          ),
          j.signal,
        ),
      output,
    )
  }
  function convert(scan = false) {
    if (!source) return
    void run(
      'Preparing image…',
      async (j) => {
        const c = await raster(source, page, rotation, j.signal)
        try {
          const blob = await imageOutput(c, crop, w, h, !scan && png, kb, j.signal)
          return inspect(
            new File(
              [blob],
              nameFor(
                source.file,
                'edited',
                blob.type === 'image/png' ? 'image/png' : 'image/jpeg',
              ),
              { type: blob.type },
            ),
            j.signal,
          )
        } finally {
          release(c)
        }
      },
      (v) => {
        output(v)
        if (scan) add([...pages, v.file])
      },
    )
  }
  function ocr() {
    if (!source || !consent) return
    void run(
      'Starting local OCR…',
      async (j) => {
        const c = await raster(source, page, rotation, j.signal)
        try {
          return await readLocal(c, language, j)
        } finally {
          release(c)
        }
      },
      (v) => {
        read(v || 'No readable text found.')
        fill({
          APPLICANT: v.match(/(?:^|\n)\s*(?:Name|नाम)\s*[:-]\s*([^\n]+)/i)?.[1] || '',
          DOB: v.match(/\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/)?.[0] || '',
          ADDRESS: v.match(/(?:^|\n)\s*(?:Address|पता)\s*[:-]\s*([^\n]+)/i)?.[1] || '',
          PHONE: v.match(/\b[6-9]\d{9}\b/)?.[0] || '',
          EMAIL: v.match(/[\w.+-]+@[\w.-]+\.\w+/)?.[0] || '',
        })
      },
    )
  }
  return (
    <div className={'tool-editor' + (source ? ' with-document' : '')}>
      {source && (
        <section className="tool-stage pd-card">
          <Preview
            source={source}
            rotation={rotation}
            crop={source.type === 'application/pdf' ? undefined : crop}
            page={page}
            change={(n) => {
              go(n)
              read('')
            }}
            label={
              reading
                ? 'Source document'
                : source.type === 'application/pdf'
                  ? 'PDF preview'
                  : 'Crop preview'
            }
          />
        </section>
      )}
      <section className="tool-options pd-stack pd-card">
        {!source && !pages.length ? (
          <div className="tool-select-intro">
            <span>
              <FileUp size={24} />
            </span>
            <h2>
              {reading
                ? 'Choose a page to read'
                : mode === 'pdf'
                  ? 'Choose a PDF'
                  : scanning
                    ? 'Start a scan'
                    : 'Choose your image'}
            </h2>
            <p>
              {reading ? 'PDF, JPG or PNG' : mode === 'pdf' ? 'PDF' : 'JPG or PNG'} · Up to 20 MB
            </p>
          </div>
        ) : (
          <h2>
            {reading
              ? 'Check extracted details'
              : scanning
                ? 'Scan settings'
                : mode === 'pdf'
                  ? 'Compression settings'
                  : 'Upload requirements'}
          </h2>
        )}
        {mode === 'compare' && (
          <strong>
            {first ? '2 of 2 · Choose the second document' : '1 of 2 · Choose the first document'}
          </strong>
        )}
        {mode === 'fill' && !onFields && (
          <p>
            Review the extracted text with the applicant before using it. Scans can contain errors.
          </p>
        )}
        <div className="fa-actions editor-pickers">
          <Picker label="Choose document" accept={accept} onPick={(files) => pick(files[0])} />
          {scanning && (
            <Picker
              camera
              label="Scan page"
              accept={imageTypes}
              onPick={(files) => pick(files[0])}
            />
          )}
        </div>
        <small className="editor-privacy">
          <ShieldCheck size={15} />
          Processing stays on this device until you share or submit a file.
        </small>
        {source && (
          <>
            <strong className="source-info">
              {source.file.name} · {bytes(source.file.size)} ·{' '}
              {source.type === 'application/pdf'
                ? source.pages + ' pages'
                : source.width + ' × ' + source.height}
            </strong>
            {!reading && (
              <>
                {' '}
                <label>
                  Target size in KB
                  <input
                    type="number"
                    min="1"
                    max={maxKB}
                    value={kb || ''}
                    onChange={(e) => limit(+e.target.value)}
                  />
                </label>
                {source.type === 'application/pdf' ? (
                  <>
                    <p>
                      Compression makes an image copy. Check readability. Selectable text,
                      signatures and interactive fields may be lost.
                    </p>
                    <button
                      className="btn outline"
                      type="button"
                      disabled={kb < 1 || kb > maxKB}
                      onClick={() => pdf([source.file])}
                    >
                      Compress PDF
                    </button>
                  </>
                ) : (
                  <>
                    <details open={scanning}>
                      <summary>Crop or rotate</summary>
                      <div className="pd-stack">
                        <div className="fa-actions">
                          <RotateButton
                            rotate={() => {
                              turn((rotation + 90) % 360)
                              trim(full)
                            }}
                          />
                          <button
                            type="button"
                            className="btn outline"
                            onClick={() =>
                              run(
                                'Finding edges…',
                                async (j) => {
                                  const c = await raster(source, page, rotation, j.signal)
                                  try {
                                    return edges(c)
                                  } finally {
                                    release(c)
                                  }
                                },
                                trim,
                              )
                            }
                          >
                            Detect edges
                          </button>
                          <span>{rotation}°</span>
                        </div>
                        <div className="fa-grid">
                          {(Object.keys(full) as (keyof typeof full)[]).map((k) => (
                            <label key={k}>
                              Crop {k} %
                              <input
                                type="number"
                                min="0"
                                max="99"
                                value={crop[k]}
                                onChange={(e) =>
                                  trim({ ...crop, [k]: Math.max(0, Math.min(99, +e.target.value)) })
                                }
                              />
                            </label>
                          ))}
                        </div>
                      </div>
                    </details>
                    {!scanning && (
                      <div className="fa-grid">
                        <label>
                          Width (px)
                          <input
                            type="number"
                            min="1"
                            max="8000"
                            placeholder="Auto"
                            value={w || ''}
                            onChange={(e) => width(+e.target.value)}
                          />
                        </label>
                        <label>
                          Height (px)
                          <input
                            type="number"
                            min="1"
                            max="8000"
                            placeholder="Auto"
                            value={h || ''}
                            onChange={(e) => height(+e.target.value)}
                          />
                        </label>
                        <select
                          aria-label="Output format"
                          value={png ? 'PNG' : 'JPG'}
                          onChange={(e) => format(e.target.value === 'PNG')}
                        >
                          <option>JPG</option>
                          <option>PNG</option>
                        </select>
                      </div>
                    )}
                    <div className="fa-actions">
                      {!scanning ? (
                        <button
                          type="button"
                          className="btn primary"
                          disabled={kb < 1 || kb > maxKB}
                          onClick={() => convert()}
                        >
                          {mode === 'photo' ? 'Resize photo' : 'Resize signature'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn outline"
                          disabled={pages.length >= 30 || kb < 1 || kb > maxKB || !!job.progress}
                          onClick={() => convert(true)}
                        >
                          Add scan page
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
            {reading && (
              <>
                <div className="pd-stack">
                  <label>
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => {
                        agree(e.target.checked)
                        if (!e.target.checked) {
                          job.cancel()
                          read('')
                          fill({})
                        }
                      }}
                    />{' '}
                    The applicant agrees to read this page on this device.
                  </label>
                  <select
                    aria-label="OCR language"
                    value={language}
                    onChange={(e) => lang(e.target.value)}
                  >
                    <option value="eng">English</option>
                    <option value="eng+hin">English + Hindi</option>
                  </select>
                  <button
                    type="button"
                    className="btn outline"
                    disabled={!consent || !!job.progress}
                    onClick={ocr}
                  >
                    Read this page
                  </button>
                  {text && (
                    <>
                      <textarea rows={6} value={text} onChange={(e) => read(e.target.value)} />
                      <Copy label="OCR text" value={text} className="btn outline">
                        Copy text
                      </Copy>
                      {reading && (
                        <>
                          <p>Check each value. Clear any incorrect field before using it.</p>
                          {Object.entries(fields)
                            .filter(([k]) => mode !== 'compare' || ['APPLICANT', 'DOB'].includes(k))
                            .map(([k, v]) => (
                              <label key={k}>
                                {fieldNames[k]}
                                <input
                                  value={v}
                                  onChange={(e) => fill({ ...fields, [k]: e.target.value })}
                                />
                              </label>
                            ))}
                          {mode === 'compare' ? (
                            first ? (
                              <Comparison first={first} second={fields} />
                            ) : (
                              <button
                                type="button"
                                className="btn primary"
                                onClick={() => {
                                  saveFirst(fields)
                                  set(undefined)
                                  read('')
                                  fill({})
                                  agree(false)
                                  go(1)
                                }}
                              >
                                Continue to second document
                              </button>
                            )
                          ) : onFields ? (
                            <button
                              type="button"
                              className="btn primary"
                              disabled={!consent}
                              onClick={() => onFields(fields)}
                            >
                              Use checked fields
                            </button>
                          ) : (
                            <Copy
                              className="btn outline"
                              label="checked details"
                              value={Object.entries(fields)
                                .filter(([, v]) => v.trim())
                                .map(([k, v]) => fieldNames[k] + ' · ' + v)
                                .join('\n')}
                            >
                              Copy checked details
                            </Copy>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </>
        )}
        {!!pages.length && (
          <div className="pd-stack">
            <h3>Scan pages · {pages.length}</h3>
            <small>
              Add the next image using Scan page or Choose document. Clear pages before starting a
              different customer.
            </small>
            <button
              type="button"
              className="textlink"
              onClick={() => {
                job.cancel()
                add([])
                output(undefined)
                set(undefined)
                read('')
                fill({})
                agree(false)
              }}
            >
              Clear scan
            </button>
            {pages.map((p, i) => (
              <div className="between" key={i}>
                {i + 1}. {p.name}
                <button
                  type="button"
                  className="textlink"
                  onClick={() => add(pages.filter((_, k) => k !== i))}
                >
                  Remove page
                </button>
              </div>
            ))}
            <button className="btn outline" type="button" onClick={() => pdf(pages)}>
              Make scan PDF
            </button>
          </div>
        )}
        <TaskStatus job={job} />
        {result && (
          <div className="editor-output pd-stack">
            <h2>Output</h2>
            <OutputPreview key={result.file.lastModified} source={result} />
            <Result
              file={result.file}
              onFile={onFile}
              over={result.file.size > kb * 1024}
              detail={
                result.file.size > kb * 1024
                  ? 'Above target. Reduce dimensions or increase the limit.'
                  : result.type === 'application/pdf'
                    ? result.pages + ' pages'
                    : result.width + ' × ' + result.height
              }
            />
            {allowShare && (
              <Share key={result.file.name + result.file.lastModified} file={result.file} />
            )}
          </div>
        )}
      </section>
    </div>
  )
}
function OutputPreview({ source, label = 'Output preview' }: { source: Source; label?: string }) {
  const [page, set] = useState(1)
  return <Preview source={source} page={page} change={set} label={label} />
}
function Share({ file }: { file: File }) {
  const { member } = useShop(),
    { busy, issue, run } = useAction(),
    [link, set] = useState<{ url: string; expiresAt: string }>()
  return (
    <>
      {link ? (
        <>
          <Copy value={link.url} label="scan link" className="btn outline">
            Copy private scan link
          </Copy>
          <small>
            Link expires{' '}
            <time dateTime={link.expiresAt}>
              {shortDate(link.expiresAt)} at {clockTime(link.expiresAt)}
            </time>
            .
          </small>
          {!member.shopOrigin && <small>Local link works on this computer only.</small>}
        </>
      ) : (
        <button
          className="btn outline"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const shared = await shareScan(file)
              set({
                url:
                  (member.shopOrigin || location.origin) +
                  '/scan/' +
                  encodeURIComponent(shared.token),
                expiresAt: shared.expiresAt,
              })
            })
          }
        >
          Share privately for 1 hour
        </button>
      )}
      {issue}
    </>
  )
}
