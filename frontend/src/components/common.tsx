import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type PropsWithChildren,
} from 'react'
import { Link } from 'react-router'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock3,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  PackageCheck,
  Printer,
  RefreshCw,
  Send,
  X,
} from 'lucide-react'
import {
  clockTime,
  fileMeta,
  lifecycle,
  printedPages,
  received,
  statuses,
  type OrderFile,
  type Receipt,
  type Status,
} from '../model'
import { message } from '../api/types'

export function Logo() {
  return (
    <span className="logotype">
      <img width="32" height="32" src="/mark.svg" alt="" />
      PrintDrop
    </span>
  )
}
export function Thumb({ file }: { file: OrderFile & { thumbnail?: string } }) {
  const pdf = file.contentType === 'application/pdf'
  return file.thumbnail ? (
    <img alt="" className={'thumb' + (pdf ? '' : ' photo')} src={file.thumbnail} />
  ) : (
    <span className={'file-type ' + (pdf ? 'pdf' : 'image')} aria-hidden="true">
      {pdf ? <FileText size={19} /> : <ImageIcon size={19} />}
      <span>{pdf ? 'PDF' : file.contentType === 'image/png' ? 'PNG' : 'JPG'}</span>
    </span>
  )
}
export function FileHeader({
  file,
  children,
}: PropsWithChildren<{ file: OrderFile & { thumbnail?: string } }>) {
  return (
    <div className="row file-label">
      <Thumb file={file} />
      <div className="grow">
        <h3 className="filename">{file.name}</h3>
        <p>{fileMeta(file)}</p>
      </div>
      {children}
    </div>
  )
}
export function PrintCount({ files }: { files: OrderFile[] }) {
  const total = printedPages(files)
  if (total === null) return null
  return (
    <div className="between print-count">
      <span>Pages including copies</span>
      <strong>{total.toLocaleString('en-IN')}</strong>
    </div>
  )
}

export function Title({ text }: { text: string }) {
  useEffect(() => {
    document.title = text + ' · PrintDrop'
  }, [text])
  return null
}

export function Dialog({
  title,
  close,
  children,
  className = '',
  busy = false,
  prefix,
}: PropsWithChildren<{
  title: string
  close: () => void
  className?: string
  busy?: boolean
  prefix?: ReactNode
}>) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current!
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    return () => {
      dialog.close()
      document.body.style.overflow = overflow
    }
  }, [])
  return (
    <dialog
      className={'sheet ' + className}
      ref={ref}
      aria-labelledby={id}
      onClick={(e) => {
        if (!busy && e.target === ref.current) {
          const b = e.currentTarget.getBoundingClientRect()
          if (
            e.clientX < b.left ||
            e.clientX > b.right ||
            e.clientY < b.top ||
            e.clientY > b.bottom
          )
            close()
        }
      }}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      {prefix}
      <div className="between layer-head">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          className="iconbtn"
          aria-label="Close"
          disabled={busy}
          onClick={close}
        >
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function Alert({ children, retry }: PropsWithChildren<{ retry?: () => void }>) {
  return (
    <div className="notice bad" role="alert">
      <AlertCircle size={17} />
      <span className="grow">{children}</span>
      {retry && (
        <button type="button" className="textlink" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  )
}

export function Busy({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="busy">
      <LoaderCircle size={22} className="spin" />
      {children}
    </div>
  )
}

export function Problem({
  title,
  error,
  retry,
  children,
}: {
  title: string
  error: unknown
  retry?: () => void
  children?: ReactNode
}) {
  return (
    <main className="empty-content problem">
      <Title text={title} />
      <Logo />
      <span className="well warm">
        <AlertCircle size={32} />
      </span>
      <h1>{title}</h1>
      <p>{message(error)}</p>
      <div className="row">
        {retry && (
          <button type="button" className="btn outline" onClick={retry}>
            <RefreshCw size={16} />
            Try again
          </button>
        )}
        {children || (
          <Link className="btn ghost" to="/">
            <ArrowLeft size={16} />
            Home
          </Link>
        )}
      </div>
    </main>
  )
}

export function Select({
  label,
  value,
  options,
  change,
  disabled,
}: {
  label: string
  value: string
  options: readonly (readonly [string, string])[]
  change: (v: string) => void
  disabled?: boolean
}) {
  return (
    <span className="selectbox">
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => change(e.target.value)}
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <ChevronDown size={16} />
    </span>
  )
}

const Feedback = createContext<(text: string) => void>(() => {})
export const useFeedback = () => useContext(Feedback)
export function FeedbackProvider({ children }: PropsWithChildren) {
  const [feedback, setFeedback] = useState('')
  const timer = useRef<number | undefined>(undefined)
  const show = useCallback((text: string) => {
    clearTimeout(timer.current)
    setFeedback(text)
    timer.current = window.setTimeout(() => setFeedback(''), 3400)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <Feedback.Provider value={show}>
      {children}
      <div role="status" className="sr-live">
        {feedback && (
          <div className="toast">
            <ClipboardCheck size={16} />
            {feedback}
          </div>
        )}
      </div>
    </Feedback.Provider>
  )
}

export function Copy({
  value,
  label,
  children,
  className,
}: PropsWithChildren<{ value: string; label: string; className: string }>) {
  const notify = useFeedback()
  const [fallback, setFallback] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      notify(label + ' copied')
    } catch {
      setFallback(true)
    }
  }
  return (
    <>
      <button
        type="button"
        title={'Copy ' + label.toLowerCase()}
        aria-label={'Copy ' + label.toLowerCase()}
        className={className}
        onClick={copy}
      >
        {children}
      </button>
      {fallback && (
        <Dialog title={'Copy ' + label.toLowerCase()} close={() => setFallback(false)}>
          <p>Select and copy the text below.</p>
          <input
            className="field copy-field"
            aria-label={label}
            value={value}
            readOnly
            onFocus={(e) => e.target.select()}
            autoFocus
          />
        </Dialog>
      )}
    </>
  )
}

export function statusClass(status: Status) {
  return status === 'READY_FOR_PICKUP' ? 'ready' : status.toLowerCase()
}
export function Badge({ status }: { status: Status }) {
  return (
    <span className={'status ' + statusClass(status)}>
      <i />
      {statuses[status]}
    </span>
  )
}
export function Timeline({ record }: { record: Receipt }) {
  const s = record.status
  const special = s === 'REJECTED' || s === 'CANCELLED' || s === 'EXPIRED'
  const sequence = special ? record.events.map((e) => e.status) : lifecycle
  const current = sequence.indexOf(s)
  const CurrentIcon = {
    SUBMITTED: Send,
    ACCEPTED: Check,
    PRINTING: Printer,
    READY_FOR_PICKUP: PackageCheck,
    COLLECTED: Check,
    EXPIRED: Clock3,
    CANCELLED: X,
    REJECTED: X,
  }[s]
  return (
    <ol className="timeline" aria-label="Order progress">
      {sequence.map((stage, i) => {
        const done = i < current || s === 'COLLECTED'
        const time = record.events.find((e) => e.status === stage)?.at
        const now = current === i
        return (
          <li
            key={stage}
            className={done ? 'done' : now ? 'now' + (special ? ' stop' : '') : 'future'}
            aria-current={now ? 'step' : undefined}
          >
            <span>{done ? <Check size={14} /> : now ? <CurrentIcon size={14} /> : <i />}</span>
            <div>{statuses[stage]}</div>
            {time && (
              <time title={new Date(time).toLocaleString('en-IN')} dateTime={time}>
                {new Date(time).toDateString() === new Date(record.createdAt).toDateString()
                  ? clockTime(time)
                  : received(time, true)}
              </time>
            )}
          </li>
        )
      })}
    </ol>
  )
}
