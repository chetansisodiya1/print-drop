import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
  type ReactNode,
} from 'react'
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  LoaderCircle,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { Alert } from '../components/common'
import { bytes } from '../model'
import { decode, drawImage, release, renderPage, withPdf, type Job, type Source } from './files'

export type UseFile = (file: File) => void

// Replacing a file or leaving a tool invalidates every pending preview and result.
export function useJob() {
  const current = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const cancel = useCallback(() => {
    current.current?.abort()
    current.current = null
    setProgress('')
    setError('')
  }, [])
  const run = useCallback(
    async <T,>(message: string, work: (job: Job) => Promise<T>, done: (value: T) => void) => {
      cancel()
      const controller = new AbortController()
      current.current = controller
      const { signal } = controller
      const report = (text: string) => {
        if (!signal.aborted) setProgress(text)
      }
      report(message)
      try {
        const result = await work({ signal, report })
        if (!signal.aborted) done(result)
      } catch (e) {
        if (!signal.aborted)
          setError(
            e instanceof Error && e.message
              ? e.message
              : 'Couldn’t prepare this file. Please try again.',
          )
      } finally {
        if (!signal.aborted) {
          current.current = null
          setProgress('')
        }
      }
    },
    [cancel],
  )
  useEffect(() => () => current.current?.abort(), [])
  return { run, cancel, error, progress }
}

export function TaskStatus({
  job,
  canStop = true,
}: {
  job: ReturnType<typeof useJob>
  canStop?: boolean
}) {
  if (job.error) return <Alert>{job.error}</Alert>
  if (!job.progress) return null
  return (
    <div className="notice dt-status" role="status">
      <LoaderCircle size={17} className="spin" />
      <span className="grow">{job.progress}</span>
      {canStop && (
        <button className="textlink" type="button" onClick={job.cancel}>
          Cancel
        </button>
      )}
    </div>
  )
}

export function Warning({ children }: PropsWithChildren) {
  return (
    <div className="notice dt-warning" role="alert">
      <AlertTriangle size={17} />
      <span>{children}</span>
    </div>
  )
}

export function Picker({
  label,
  accept,
  onPick,
  multiple,
  camera,
  disabled,
  className = 'btn outline',
}: {
  label: string
  accept: string
  onPick: (files: File[]) => void
  multiple?: boolean
  camera?: boolean
  disabled?: boolean
  className?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        hidden
        type="file"
        aria-label={label}
        multiple={multiple}
        capture={camera ? 'environment' : undefined}
        accept={accept}
        ref={input}
        disabled={disabled}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          if (files.length) onPick(files)
        }}
      />
      <button
        type="button"
        className={className}
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {camera ? <Camera size={17} /> : <FolderOpen size={17} />}
        {label}
      </button>
    </>
  )
}

export function NumberInput({
  label,
  value,
  change,
  max,
  placeholder,
  optional,
}: {
  label: string
  value: string
  change: (value: string) => void
  max: number
  placeholder?: string
  optional?: boolean
}) {
  return (
    <label className="dt-field">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        value={value}
        placeholder={placeholder}
        required={!optional}
        onChange={(e) => change(e.currentTarget.value)}
      />
    </label>
  )
}

export function RotateButton({ rotate }: { rotate: () => void }) {
  return (
    <button type="button" className="btn small outline" onClick={rotate}>
      <RotateCw size={15} /> Rotate 90°
    </button>
  )
}

export function useUrl(blob?: Blob) {
  const [url, setUrl] = useState<{ blob: Blob; href: string }>()
  useEffect(() => {
    if (!blob) return setUrl(undefined)
    const href = URL.createObjectURL(blob)
    setUrl({ blob, href })
    return () => URL.revokeObjectURL(href)
  }, [blob])
  return url?.blob === blob ? url?.href : undefined
}

export function Result({
  file,
  onFile,
  detail,
  over,
  children,
}: PropsWithChildren<{
  file: File
  onFile?: UseFile
  detail: string
  over?: boolean
}>) {
  const url = useUrl(file)
  return (
    <div className="dt-result">
      <div className="row">
        <span className={'well ' + (over ? 'warm' : 'positive')}>
          {over ? <AlertTriangle size={18} /> : <Check size={19} />}
        </span>
        <div className="grow" role="status">
          <h3>{file.name}</h3>
          <p>
            {bytes(file.size)} · {detail}
          </p>
        </div>
      </div>
      <div className="dt-actions">
        {onFile && (
          <button
            type="button"
            className="btn primary"
            disabled={over}
            onClick={() => onFile(file)}
          >
            <Check size={16} /> Use this file
          </button>
        )}
        {url && (
          <a
            className={'btn ' + (onFile || children ? 'outline' : 'primary')}
            href={url}
            download={file.name}
          >
            <Download size={16} /> Download
          </a>
        )}
        {children}
      </div>
    </div>
  )
}

export function CloseButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="iconbtn" aria-label={label} title={label} onClick={onClick}>
      <X size={17} />
    </button>
  )
}

export function PageNav({
  count,
  current,
  change,
}: {
  count: number
  current: number
  change: (page: number) => void
}) {
  return (
    <div className="dt-pager">
      <button
        disabled={current <= 1}
        type="button"
        aria-label="Previous page"
        className="iconbtn"
        onClick={() => change(current - 1)}
      >
        <ChevronLeft size={17} />
      </button>
      <span aria-live="polite">
        Page {current} of {count}
      </span>
      <button
        disabled={current >= count}
        type="button"
        aria-label="Next page"
        className="iconbtn"
        onClick={() => change(current + 1)}
      >
        <ChevronRight size={17} />
      </button>
    </div>
  )
}

// Rendering to our own canvas avoids sending a private document to an external viewer.
export function Preview({
  source,
  page = 1,
  change,
  label = 'Document preview',
  children,
  rotation = 0,
  crop,
}: {
  rotation?: number
  crop?: { top: number; bottom: number; left: number; right: number }
  source: Source
  page?: number
  change?: (page: number) => void
  label?: string
  children?: ReactNode
}) {
  const [zoom, setZoom] = useState(false)
  const mount = useRef<HTMLDivElement>(null)
  const job = useJob()
  const { run, cancel } = job
  useEffect(() => {
    const target = mount.current!
    const longest = zoom ? 2400 : 1200
    void run(
      'Opening preview…',
      async ({ signal }) => {
        if (source.type === 'application/pdf')
          return withPdf(source.file, signal, async (pdf) => {
            const sheet = await pdf.getPage(page)
            return renderPage(sheet, longest, signal)
          })
        return drawImage(await decode(source.file, signal), rotation, longest).canvas
      },
      (canvas) => {
        canvas.setAttribute('role', 'img')
        canvas.setAttribute('aria-label', label)
        target.replaceChildren(canvas)
      },
    )
    return () => {
      cancel()
      const canvas = target.querySelector('canvas')
      if (canvas) release(canvas)
      target.replaceChildren()
    }
  }, [source.file, source.type, label, page, zoom, rotation, run, cancel])
  return (
    <div className="dt-preview">
      <div className="dt-toolbar">
        {children ?? <strong>{label}</strong>}
        <button
          className="btn outline small"
          type="button"
          aria-pressed={zoom}
          onClick={() => setZoom(!zoom)}
        >
          {zoom ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
          {zoom ? 'Fit page' : 'Zoom in'}
        </button>
      </div>
      <div className={'dt-paper ' + (zoom ? 'dt-zoom' : '')}>
        <TaskStatus job={job} canStop={false} />
        <div
          className="dt-preview-sheet"
          ref={mount}
          style={
            crop
              ? {
                  clipPath:
                    'inset(' + [crop.top, crop.right, crop.bottom, crop.left].join('% ') + '%)',
                }
              : undefined
          }
        />
      </div>
      {change && source.type === 'application/pdf' && source.pages > 1 && (
        <PageNav count={source.pages} current={page} change={change} />
      )}
    </div>
  )
}
