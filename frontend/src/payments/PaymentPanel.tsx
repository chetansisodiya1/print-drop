import { useState, useEffect, type ReactNode } from 'react'
import { Banknote, Check, Printer, Wallet } from 'lucide-react'
import { Copy, Alert, Dialog } from '../components/common'
import { request } from '../api/http'
import { message } from '../api/types'
import { downloadAsset } from '../api/assets'
import { notifyChange } from '../api'
import { prepareFile } from '../customer/documents'
import { instructions } from '../model'

type Method = 'UPI' | 'CASH'
export type PaymentReceipt = {
  amount: number
  method: Method | null
  paidAt: string | null
  confirmedBy: string | null
  upiId: string | null
  hasQr: boolean
  adjustment: string | null
}
export const money = (n: number) =>
  '₹' +
  (n / 100).toLocaleString('en-IN', {
    minimumFractionDigits: n % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })
export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, run, issue: error && <Alert>{error}</Alert> }
}
export function PrivateFile({
  path,
  label,
  children,
  printable = false,
}: {
  path: string
  label: string
  children?: ReactNode
  printable?: boolean
}) {
  const { busy, run, issue } = useAction()
  const [file, setFile] = useState<{ url: string; type: string; blob: Blob }>()
  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file.url)
    },
    [file],
  )
  return (
    <>
      <button
        type="button"
        className="btn outline"
        disabled={busy}
        onClick={() =>
          run(async () => {
            const blob = await downloadAsset(path)
            if (!['image/jpeg', 'image/png', 'application/pdf'].includes(blob.type))
              throw Error('This preview format is unavailable.')
            setFile({ url: URL.createObjectURL(blob), type: blob.type, blob })
          })
        }
      >
        {busy ? 'Opening…' : children || label}
      </button>
      {issue}
      {file && (
        <Dialog title={label} close={() => setFile(undefined)}>
          <div className="pd-stack">
            {file.type.startsWith('image/') ? (
              <img
                style={{ maxHeight: '55vh', width: '100%', objectFit: 'contain' }}
                src={file.url}
                alt={label}
              />
            ) : (
              <iframe title={label} src={file.url} style={{ width: '100%', height: '50vh' }} />
            )}
            {printable && (
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const { printFile } = await import('../shop/print')
                    const name =
                      'Acknowledgement.' +
                      (file.type === 'application/pdf'
                        ? 'pdf'
                        : file.type === 'image/png'
                          ? 'png'
                          : 'jpg')
                    const draft = await prepareFile(
                      new File([file.blob], name, { type: file.type }),
                      { sizes: ['A4'], colour: true, maxFileMB: 20 },
                    )
                    await printFile(file.blob, instructions(draft), {
                      signal: new AbortController().signal,
                      progress: () => {},
                    })
                  })
                }
              >
                Print acknowledgement
              </button>
            )}
            {printable && issue}
            <a className="btn outline" href={file.url} download={label}>
              Save a copy
            </a>
          </div>
        </Dialog>
      )}
    </>
  )
}
type Props = {
  payment: PaymentReceipt
  code: string
  shopName: string
  reload: () => void
  kind: 'print' | 'application'
  id?: string
  token?: string
  owner?: boolean
}
export function PaymentPanel({
  payment: p,
  code,
  shopName,
  reload,
  kind,
  id,
  token,
  owner,
}: Props) {
  const { busy, run, issue } = useAction()
  const [method, setMethod] = useState<Method>(),
    [reference, setRef] = useState(''),
    [note, setNote] = useState('')
  const base = id
    ? '/shop/payments/' + encodeURIComponent(id)
    : '/public/' +
      (kind === 'print' ? 'track' : 'applications') +
      '/' +
      encodeURIComponent(token || '')
  async function post(action: 'confirm' | 'adjust', body: unknown) {
    await request(base + '/' + action, { method: 'POST', body })
    setMethod(undefined)
    notifyChange()
    reload()
  }
  return (
    <section className="pd-card pd-stack payment-panel">
      <div className="pd-receipt pd-stack">
        <div className="between">
          <div className="payment-label">
            <strong>{p.method ? 'Paid · ' + p.method : 'Payment due'}</strong>
            {id && (
              <span className={p.method ? 'settled' : 'outstanding'}>
                {p.method ? (
                  <>
                    <Check size={13} />
                    Confirmed
                  </>
                ) : (
                  'Pending'
                )}
              </span>
            )}
          </div>
          <strong className="total-due">{money(p.amount)}</strong>
        </div>
        {(!id || p.method) && (
          <p>
            {shopName} · {code}
          </p>
        )}
        {p.paidAt && (
          <small>
            {new Date(p.paidAt).toLocaleString('en-IN')}
            {p.confirmedBy && ' · Confirmed by ' + p.confirmedBy}
          </small>
        )}
        {p.adjustment && <p>Adjustment · {p.adjustment}</p>}
      </div>
      {p.method ? (
        <>
          <button
            className="btn outline"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const { printReceipt } = await import('../shop/print')
                printReceipt(
                  shopName,
                  code,
                  [
                    'Paid · ' + p.method + ' · ' + money(p.amount),
                    p.paidAt ? new Date(p.paidAt).toLocaleString('en-IN') : '',
                    p.adjustment ? 'Adjustment · ' + p.adjustment : '',
                  ].filter(Boolean),
                )
              })
            }
          >
            <Printer size={17} /> Print receipt
          </button>
          {owner && !p.adjustment && (
            <details>
              <summary>Record refund or adjustment</summary>
              <p>Record only. Settle the amount with the customer separately.</p>
              <input
                className="field"
                maxLength={200}
                placeholder="Customer-visible note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                className="btn outline"
                disabled={busy || !note.trim()}
                onClick={() => run(() => post('adjust', { note }))}
              >
                Save note
              </button>
            </details>
          )}
        </>
      ) : id ? (
        <>
          <div className="payment-methods">
            {(['UPI', 'CASH'] as const).map((m) => (
              <button
                key={m}
                className="btn outline"
                disabled={busy}
                onClick={() => {
                  setRef('')
                  setMethod(m)
                }}
              >
                {m === 'UPI' ? (
                  <>
                    <svg width="19" height="20" viewBox="0 0 20 22" aria-hidden="true">
                      <path fill="#087d4f" d="M12 0l7 11L6 22z" />
                      <path fill="#ff8600" d="M7 0l7 11L1 22z" />
                    </svg>{' '}
                    UPI received
                  </>
                ) : (
                  <>
                    <Banknote size={19} /> Cash received
                  </>
                )}
              </button>
            ))}
          </div>
          {method && (
            <Dialog
              busy={busy}
              title={'Confirm ' + money(p.amount) + ' · ' + code}
              close={() => setMethod(undefined)}
            >
              <div className="pd-stack">
                <p>
                  {method === 'UPI'
                    ? 'Check this transaction in your UPI app. Match the payer and reference to this order before confirming.'
                    : 'Confirm only after counting the cash.'}
                </p>
                {method === 'UPI' && (
                  <input
                    className="field"
                    aria-label="Transaction reference"
                    maxLength={48}
                    placeholder="Transaction reference (optional)"
                    value={reference}
                    onChange={(e) => setRef(e.target.value.trim())}
                  />
                )}
                {issue}
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      post('confirm', {
                        method,
                        amount: p.amount,
                        reference: reference || null,
                      }),
                    )
                  }
                >
                  Confirm {method} payment
                </button>
              </div>
            </Dialog>
          )}
        </>
      ) : (
        <>
          <p className="counter-payment">
            <Wallet size={18} />
            <span>
              Pay cash at the counter
              {(p.upiId || p.hasQr) &&
                ' or pay the shop directly by UPI. Check the payee before paying'}
              .
            </span>
          </p>
          {p.hasQr && <PrivateFile path={base + '/payment-qr'} label="Show UPI QR" />}
          {p.upiId && (
            <>
              <strong>{p.upiId}</strong>
              <Copy className="btn outline" label="UPI ID" value={p.upiId}>
                Copy UPI ID
              </Copy>
            </>
          )}
        </>
      )}
      {!method && issue}
    </section>
  )
}
