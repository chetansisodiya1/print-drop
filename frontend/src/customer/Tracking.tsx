import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  ArrowRight,
  CircleAlert,
  Copy as CopyIcon,
  Link2,
  RefreshCw,
  ShieldCheck,
  Check,
  Clock3,
  Printer,
  ReceiptText,
  LockKeyhole,
  PackageCheck,
} from 'lucide-react'
import { api, notifyChange } from '../api'
import { message, RequestError } from '../api/types'
import { useResource } from '../api/useResource'
import {
  Alert,
  Busy,
  Copy,
  Dialog,
  Problem,
  statusClass,
  Timeline,
  Title,
} from '../components/common'
import { closedFileNotice, deadlineNotice, groupOf, shopPath, type Tracking } from '../model'
import { CustomerHeader } from './CustomerHeader'

function heading(record: Tracking): [string, string] {
  switch (record.status) {
    case 'SUBMITTED':
      if (record.quote?.revised && !record.quote.approval)
        return [
          'Review changes',
          'Check the updated work and total. Approve the changes or cancel the order.',
        ]
      return ['Order received', 'The shop will review your files.']
    case 'ACCEPTED':
      return [
        'Order accepted',
        'The shop has accepted your request. Ask at the counter if you need to make a change.',
      ]
    case 'PRINTING':
      return [
        'Printing now',
        'The shop is working on your files. This page updates when your prints are ready.',
      ]
    case 'READY_FOR_PICKUP':
      return [
        'Ready for pickup',
        record.payment?.method
          ? 'Payment confirmed. Show this code at the counter within 2 hours.'
          : 'Show this code and pay any balance at the counter within 2 hours.',
      ]
    case 'COLLECTED':
      return ['Prints collected', 'Your order is complete. Thanks for using PrintDrop.']
    case 'CANCELLED':
      return [
        'Order cancelled',
        'Your request was removed from the queue before printing. You can send a new order at any time.',
      ]
    case 'REJECTED':
      return [
        'Order declined',
        record.reason || 'Ask the shop what to change before you send a new request.',
      ]
    case 'EXPIRED':
      return [
        'Order expired',
        'The status didn’t change for 2 hours. Check with the shop before sending another request.',
      ]
  }
}

import { Bill } from '../pricing/Bill'
import { PaymentPanel } from '../payments/PaymentPanel'
// Encode only the short counter code. The link with the private token stays separate.
function PickupBarcode({ code }: { code: string }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    let active = true
    void import('jsbarcode')
      .then(({ default: barcode }) => {
        if (active && ref.current)
          barcode(ref.current, code, {
            format: 'CODE128',
            height: 24,
            displayValue: false,
            margin: 0,
            width: 1.6,
            lineColor: '#24221f',
            background: 'transparent',
          })
      })
      .catch(() => {
        /* The text code remains available if the optional barcode cannot load. */
      })
    return () => {
      active = false
    }
  }, [code])
  return <svg ref={ref} aria-hidden="true" className="pickup-barcode" />
}

export function TrackOrder() {
  const navigate = useNavigate()
  const { token = '' } = useParams()
  const tracking = useResource('tracking/' + token, () => api.track(token), true)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  async function cancel() {
    if (busy) return
    setIssue('')
    setBusy(true)
    try {
      const updated = await api.cancel(token)
      tracking.set(updated)
      notifyChange()
    } catch (e) {
      setIssue(
        e instanceof RequestError && e.status === 409
          ? 'The shop already updated this order. Check its latest status below.'
          : message(e),
      )
      void tracking.reload()
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }
  const { error, value: job, reload } = tracking
  const invalid = error instanceof RequestError && [403, 404, 410].includes(error.status)
  if (invalid)
    return (
      <Problem
        title="Link unavailable"
        error={
          new Error(
            'Use the full private link you saved after sending the order. If it has expired, ask at the counter.',
          )
        }
      />
    )
  if (!job)
    return error ? (
      <Problem title="Couldn’t get your order" error={error} retry={reload} />
    ) : (
      <Busy>Checking your order…</Busy>
    )
  const [title, description] = heading(job)
  const s = job.status
  const closed = groupOf(s) === 'history'
  const waiting = s === 'SUBMITTED' && job.quote?.revised && !job.quote.approval
  const Icon = waiting
    ? Clock3
    : s === 'SUBMITTED'
      ? ReceiptText
      : s === 'READY_FOR_PICKUP'
        ? PackageCheck
        : s === 'PRINTING'
          ? Printer
          : s === 'ACCEPTED' || s === 'COLLECTED'
            ? Check
            : CircleAlert
  return (
    <div
      className={'customer phone tracking-page ' + statusClass(s) + (waiting ? ' awaiting' : '')}
    >
      <Title text={title} />
      <CustomerHeader
        home={shopPath(job.shop.slug)}
        title="Order status"
        back={() => void navigate(shopPath(job.shop.slug))}
        backLabel="Back to shop"
        action={
          !closed && (
            <button
              className="iconbtn"
              aria-label="Refresh order status"
              title="Refresh order status"
              onClick={reload}
              disabled={tracking.pending}
            >
              <RefreshCw size={18} className={tracking.pending ? 'spin' : ''} />
            </button>
          )
        }
      />
      <main className="tracking-layout">
        <section className="tracking">
          <div className="status-head" aria-live="polite">
            <span>
              <Icon size={24} />
            </span>
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
          {!!error && (
            <Alert retry={reload}>Couldn’t refresh. This is the last status we received.</Alert>
          )}
          {issue && <Alert>{issue}</Alert>}
          <article className="ticket">
            <div className="ticket-place">
              <img src="/mark.svg" width="30" height="30" alt="" />
              <div className="grow">
                <strong>{job.shop.name}</strong>
                <small>{job.shop.address}</small>
              </div>
              <Copy value={job.code} label="Order code" className="iconbtn">
                <CopyIcon size={17} />
              </Copy>
            </div>
            <div className="tear" />
            <div className="ticket-label">{closed ? 'Order code' : 'Pickup code'}</div>
            <div className="ticket-code">{job.code}</div>
            {job.expiresAt && (
              <div className="deadline">
                <Clock3 size={14} />
                <span>{deadlineNotice(job)}</span>
              </div>
            )}
            {!closed && <PickupBarcode code={job.code} />}
          </article>
          {closed && (
            <div className="hint tracking-info">
              <ShieldCheck size={16} />
              {closedFileNotice(job)}
            </div>
          )}
        </section>
        <section className="track-status">
          <h2 className="wide-only">Order progress</h2>
          <Timeline record={job} />
          <Bill job={job} token={token} reload={reload} />
          {job.payment && (
            <PaymentPanel
              key={token}
              kind="print"
              code={job.code}
              shopName={job.shop.name}
              token={token}
              payment={job.payment}
              reload={reload}
            />
          )}
          <div className="tracking-actions">
            {closed ? (
              <Link className="btn outline full cta" to={shopPath(job.shop.slug)}>
                Back to shop <ArrowRight size={18} />
              </Link>
            ) : (
              <>
                <Copy value={location.href} label="Tracking link" className="btn primary full cta">
                  <Link2 size={18} />
                  Copy tracking link
                </Copy>
                <p className="fine">
                  <LockKeyhole size={15} />
                  Keep this link private to check your order status.
                </p>
                {s === 'SUBMITTED' && (
                  <button
                    type="button"
                    className="textlink full cancel-link"
                    disabled={busy || !!error}
                    onClick={() => setConfirm(true)}
                  >
                    Cancel order
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      </main>
      {confirm && s === 'SUBMITTED' && (
        <Dialog
          title="Cancel this order?"
          prefix={
            <span className="well negative">
              <CircleAlert size={24} />
            </span>
          }
          busy={busy}
          close={() => setConfirm(false)}
        >
          <p>
            Order {job.code} will leave the queue. You’ll need to submit a new request if you change
            your mind.
          </p>
          <div className="ask-btns">
            <button
              type="button"
              disabled={busy}
              className="btn outline"
              onClick={() => setConfirm(false)}
            >
              Keep order
            </button>
            <button
              type="button"
              className="btn critical"
              disabled={busy}
              onClick={() => void cancel()}
            >
              {busy ? 'Cancelling…' : 'Cancel order'}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
