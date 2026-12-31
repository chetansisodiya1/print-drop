import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import {
  ArrowLeft,
  Check,
  CheckCheck,
  CircleAlert,
  Clock3,
  Eye,
  Zap,
  LoaderCircle,
  PackageCheck,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react'
import { api, notifyChange } from '../api'
import { message, RequestError } from '../api/types'
import { useResource } from '../api/useResource'
import {
  Alert,
  Badge,
  Busy,
  Dialog,
  FileHeader,
  Problem,
  Timeline,
  Title,
  useFeedback,
} from '../components/common'
import {
  closedFileNotice,
  deadlineNotice,
  fileOptions,
  groupOf,
  plural,
  printable,
  received,
  statuses,
  type Job,
  type ShopAction,
} from '../model'
import { verifyPrintBlob } from '../customer/documents'
import { OrderFiles, FilePreview } from './OrderFiles'
import type { Source } from '../tools/files'
import { Bill, ReadyTime } from '../pricing/Bill'
import { PaymentPanel } from '../payments/PaymentPanel'
import { printFile } from './print'
import { useShop } from './context'

function statusHint(j: Job) {
  switch (j.status) {
    case 'SUBMITTED':
      return 'Choose Print to accept and print a file now, or accept the order to print later.'
    case 'ACCEPTED':
      return 'Choose Print for each file. The first print action starts Printing.'
    case 'PRINTING':
      return 'Check the finished prints for every file before marking the order ready.'
    case 'READY_FOR_PICKUP':
      return j.payment?.method
        ? 'Payment received. Match the customer’s code before handover.'
        : 'Match the customer’s code and check payment before handover.'
    case 'COLLECTED':
      return 'The customer collected this order.'
    case 'CANCELLED':
      return 'The customer cancelled before the shop accepted this order.'
    case 'REJECTED':
      return j.reason || 'The shop declined this order.'
    case 'EXPIRED':
      return 'This order expired after 2 hours without a status change.'
  }
}

function FileNotice({ job }: { job: Job }) {
  if (groupOf(job.status) === 'history')
    return (
      <div className="hint">
        <ShieldCheck size={16} />
        {closedFileNotice(job)} {job.deletedAt && 'The order record stays in History.'}
      </div>
    )
  if (job.status !== 'SUBMITTED') return null
  return (
    <div className="hint">
      <ShieldCheck size={16} />
      You’ll confirm acceptance before the first file opens. The customer can cancel until then.
    </div>
  )
}

export function OrderDetails({ id, embedded = false }: { id: string; embedded?: boolean }) {
  const { shop, storage, member } = useShop()
  const readsPaused = storage.value?.readsPaused
  const location = useLocation()
  const feedback = useFeedback()
  const resource = useResource('order/' + shop.slug + '/' + id, () => api.job(id), true)
  const { value: job, error, reload } = resource
  const [modal, setModal] = useState<
    'reject' | 'collect' | { fileId: string; preview: boolean } | null
  >(null)
  const [preview, showPreview] = useState<Source>()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState('')
  const [issue, setIssue] = useState('')
  const [printError, setPrintError] = useState<{ id: string; text: string; preview: boolean }>()
  const [progress, setProgress] = useState('')
  const preparing = useRef<AbortController | null>(null)
  const activeOrder = useRef<string | null>(null)
  const waiting = !!job?.quote?.revised && !job.quote.approval
  const available = (id: string) =>
    !job?.quote?.revised?.lines.some(
      (l) => l.id?.startsWith('print-') && !l.available && l.files?.includes(id),
    )
  const showPrint =
    !!job && !waiting && (job.status === 'SUBMITTED' || printable(job.status)) && !job.deletedAt
  const lostAccess = error instanceof RequestError && [401, 403, 404, 410].includes(error.status)
  useEffect(() => {
    if (!showPrint || lostAccess || readsPaused) {
      showPreview(undefined)
      return
    }
    activeOrder.current = id
    return () => {
      activeOrder.current = null
      preparing.current?.abort()
    }
  }, [id, shop.slug, showPrint, lostAccess, readsPaused])
  const from = location.state?.from
  const backPath =
    typeof from === 'string' && /^\/dashboard(\/history)?(\?|$)/.test(from)
      ? from
      : embedded
        ? '/dashboard' + location.search
        : job && groupOf(job.status) === 'history'
          ? '/dashboard/history'
          : '/dashboard'
  const back = (
    <Link className="textlink crumbs" to={backPath}>
      <ArrowLeft size={16} />
      {backPath.startsWith('/dashboard/history') ? 'Order history' : 'Order queue'}
    </Link>
  )
  if (error instanceof RequestError && error.status === 401)
    return (
      <Problem title="Sign in again" error={error}>
        <a href="/sign-in" className="btn primary">
          Sign in
        </a>
      </Problem>
    )
  if (error instanceof RequestError && [403, 404, 410].includes(error.status))
    return (
      <Problem title="Order unavailable" error={error}>
        {back}
      </Problem>
    )
  if (!job)
    return error ? (
      <Problem title="Couldn’t load this order" error={error} retry={reload}>
        {back}
      </Problem>
    ) : (
      <Busy>Getting print instructions…</Busy>
    )
  const s = job.status
  const disabled = !!busy || !!error
  const collecting = modal === 'collect'
  const confirmFile =
    modal && typeof modal === 'object' && showPrint && s === 'SUBMITTED'
      ? job.files.find((file) => file.id === modal.fileId)
      : undefined
  const showModal =
    (modal === 'reject' && s === 'SUBMITTED') || (collecting && s === 'READY_FOR_PICKUP')
  const previewRequested = !!modal && typeof modal === 'object' && modal.preview
  async function prepare(current: Job, fileId: string, view = false) {
    if (activeOrder.current !== current.id || preparing.current || readsPaused) return
    const file = current.files.find((item) => item.id === fileId)
    if (!file || !printable(current.status) || current.deletedAt) {
      setIssue('This file is no longer available for printing. Check the latest order status.')
      void reload()
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    preparing.current = controller
    setBusy(view ? 'preview-' + file.id : file.id)
    setProgress('Getting file…')
    setPrintError(undefined)
    setIssue('')
    try {
      const data = await api.document(current.id, file, signal)
      signal.throwIfAborted()
      if (view) {
        const verified = await verifyPrintBlob(data, file)
        signal.throwIfAborted()
        const original = new File([verified], file.name, { type: file.contentType })
        const source: Source =
          file.contentType === 'application/pdf'
            ? { type: file.contentType, file: original, pages: file.pageCount }
            : await (await import('../tools/files')).inspect(original, signal)
        if (!signal.aborted) showPreview(source)
        return
      }
      await printFile(data, file, { signal, progress: setProgress })
      if (current.status === 'ACCEPTED' && !signal.aborted) {
        const next = await api.update(current.id, 'PRINTING').catch(() => null)
        if (!next) {
          setIssue(
            'The print dialog opened, but the status update was not confirmed. Check the printer and refresh before retrying.',
          )
          void reload()
          return
        }
        if (activeOrder.current === current.id) resource.set(next)
        notifyChange()
      }
    } catch (e) {
      if (signal.aborted) return
      setPrintError({ id: file.id, text: message(e), preview: view })
      if (e instanceof RequestError) void reload()
    } finally {
      preparing.current = null
      setProgress('')
      setBusy('')
    }
  }
  async function update(status: ShopAction) {
    if (disabled) return
    setIssue('')
    setPrintError(undefined)
    setBusy('update')
    try {
      const next = await api.update(id, status, status === 'REJECTED' ? reason.trim() : undefined)
      resource.set(next)
      notifyChange()
      setModal(null)
      feedback(next.code + ' · ' + statuses[next.status])
      // Only open the chosen file after the server confirms acceptance.
      if (status === 'ACCEPTED' && confirmFile)
        await prepare(next, confirmFile.id, previewRequested)
    } catch (e) {
      setIssue(message(e))
      if (e instanceof RequestError && [409, 401, 403].includes(e.status)) {
        setModal(null)
        void reload()
      }
    } finally {
      setBusy('')
    }
  }
  function close() {
    setModal(null)
    setIssue('')
  }
  const closed = groupOf(s) === 'history'
  const next =
    s === 'PRINTING' ? (
      <button
        className="btn primary"
        disabled={disabled}
        onClick={() => void update('READY_FOR_PICKUP')}
      >
        <Check size={17} /> Mark ready
      </button>
    ) : s === 'READY_FOR_PICKUP' ? (
      <button
        className="btn primary"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          setIssue('')
          setModal('collect')
        }}
      >
        <CheckCheck size={17} /> Mark collected
      </button>
    ) : null
  const header = (
    <div className="order-head">
      {!embedded && back}
      <h2 aria-label={'Order ' + job.code}>{job.code}</h2>
      <Badge status={s} />
      {job.quote?.urgent && (
        <span className="urgent">
          <Zap size={14} fill="currentColor" />
          Urgent
        </span>
      )}
      {job.quote && printable(s) && <ReadyTime job={job} reload={reload} disabled={disabled} />}
      {s === 'READY_FOR_PICKUP' && job.expiresAt && (
        <span className="pickup-deadline">
          <Clock3 size={14} />
          Pickup by {received(job.expiresAt, true)}
        </span>
      )}
    </div>
  )
  return (
    <div className={'detail' + (embedded ? ' embedded' : ' standalone')}>
      <Title text={'Order ' + job.code} />
      {!!error && (
        <Alert retry={reload}>
          Updates paused. Reconnect before you print or change this order.
        </Alert>
      )}
      <section className="box order-card" aria-label="Print instructions">
        {header}
        <p className="order-received">
          Received at {received(job.createdAt, true)} · {plural(job.files.length, 'file')}
        </p>
        <OrderFiles
          job={job}
          canPrint={showPrint}
          disabled={disabled || !!readsPaused}
          busy={busy}
          available={available}
          next={next}
          open={(file, view) => {
            if (s === 'SUBMITTED') {
              setIssue('')
              setModal({ fileId: file.id, preview: view })
            } else void prepare(job, file.id, view)
          }}
          progress={(file) => (
            <>
              {(busy === file.id || busy === 'preview-' + file.id) && progress && (
                <div className="print-progress">
                  <span role="status">{progress}</span>
                  <button
                    type="button"
                    className="textlink"
                    onClick={() => preparing.current?.abort()}
                  >
                    Stop preparing
                  </button>
                </div>
              )}
              {printError?.id === file.id && printable(s) && !job.deletedAt && (
                <Alert
                  retry={
                    disabled || readsPaused
                      ? undefined
                      : () => void prepare(job, file.id, printError.preview)
                  }
                >
                  {printError.text}
                </Alert>
              )}
            </>
          )}
        />
        {s === 'READY_FOR_PICKUP' && (
          <div className="print-guide pickup-hint">
            <PackageCheck size={17} />
            {statusHint(job)}
          </div>
        )}
        {!!issue && !showModal && !confirmFile && <Alert>{issue}</Alert>}
        {closed && (
          <div className="closed-order">
            <p>{statusHint(job)}</p>
            <FileNotice job={job} />
            <Link to="/dashboard" className="btn outline small">
              Back to active orders
            </Link>
          </div>
        )}
      </section>
      {s === 'SUBMITTED' && (
        <section className="box estimate-panel">
          <Bill job={job} reload={reload} />
          <div className="between new-actions">
            <button
              className="btn danger ghost"
              disabled={disabled}
              onClick={() => {
                setReason('')
                setIssue('')
                setModal('reject')
              }}
            >
              <X size={16} />
              Reject order
            </button>
            {!waiting && (
              <button
                className="btn outline"
                disabled={disabled}
                onClick={() => void update('ACCEPTED')}
              >
                <Check size={16} />
                Accept order
              </button>
            )}
          </div>
        </section>
      )}
      {job.payment && (
        <PaymentPanel
          payment={job.payment}
          code={job.code}
          shopName={shop.name}
          id={id}
          kind="print"
          reload={reload}
          owner={member.role === 'OWNER'}
        />
      )}
      {s !== 'SUBMITTED' && <Bill job={job} reload={reload} />}
      <div className="order-links">
        {embedded && back}
        {job.expiresAt && (
          <div className="hint">
            <Clock3 size={15} />
            {deadlineNotice(job)}
          </div>
        )}
      </div>
      <details className="order-progress">
        <summary>Order progress</summary>
        <Timeline record={job} />
        {s === 'SUBMITTED' && <FileNotice job={job} />}
      </details>
      {preview && showPrint && printable(s) && !readsPaused && !error && (
        <FilePreview source={preview} close={() => showPreview(undefined)} />
      )}
      {confirmFile && (
        <Dialog
          title={previewRequested ? 'Accept order and preview?' : 'Accept order and print?'}
          busy={!!busy}
          close={close}
          prefix={
            <span className="well warm">
              <Printer size={23} />
            </span>
          }
        >
          <p>
            This accepts the entire order <strong>{job.code}</strong>.{' '}
            {previewRequested
              ? 'Only this file will open for review. Nothing will print.'
              : 'Only the file below will open in your print dialog.'}
          </p>
          <div className="print-selection">
            <FileHeader file={confirmFile} />
            <p>{fileOptions(confirmFile)}</p>
          </div>
          {!previewRequested && (
            <p>
              Keep <strong>All pages</strong> and <strong>1 copy</strong>. The requested pages and
              copies are already included. Confirm readiness separately after printing.
            </p>
          )}
          {!!issue && <Alert>{issue}</Alert>}
          <div className="ask-btns">
            <button type="button" className="btn outline" disabled={!!busy} onClick={close}>
              Go back
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={disabled || readsPaused}
              onClick={() => void update('ACCEPTED')}
            >
              {busy ? (
                <LoaderCircle size={17} className="spin" />
              ) : previewRequested ? (
                <Eye size={17} />
              ) : (
                <Printer size={17} />
              )}
              {busy ? 'Accepting…' : previewRequested ? 'Accept & preview' : 'Accept & print'}
            </button>
          </div>
        </Dialog>
      )}
      {showModal && (
        <Dialog
          close={close}
          busy={!!busy}
          title={collecting ? 'Mark order as collected?' : 'Reject order ' + job.code + '?'}
          prefix={
            collecting ? (
              <span className="well positive">
                <PackageCheck size={24} />
              </span>
            ) : (
              <span className="well negative">
                <CircleAlert size={24} />
              </span>
            )
          }
        >
          {collecting ? (
            <p>
              Confirm that the pickup code is <strong>{job.code}</strong>.{' '}
              {job.payment && !job.payment.method
                ? 'Payment is still pending. Collection leaves it pending.'
                : 'Check payment before handover.'}
              Files are scheduled for deletion in 1 hour.
            </p>
          ) : (
            <>
              <p>Tell the customer what to change. They’ll see this on their tracking page.</p>
              <label className="reason-field">
                Reason for rejection
                <textarea
                  className="reason"
                  rows={3}
                  required
                  maxLength={160}
                  placeholder="For example, we’re out of A3 paper. Please select A4."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <small className="counter">{reason.length}/160</small>
            </>
          )}
          {!!issue && <Alert>{issue}</Alert>}
          <div className="ask-btns">
            <button className="btn outline" disabled={!!busy} onClick={close}>
              Go back
            </button>
            <button
              className={'btn ' + (collecting ? 'primary' : 'critical')}
              disabled={disabled || (!collecting && !reason.trim())}
              onClick={() => void update(collecting ? 'COLLECTED' : 'REJECTED')}
            >
              {collecting ? 'Mark collected' : 'Reject order'}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
