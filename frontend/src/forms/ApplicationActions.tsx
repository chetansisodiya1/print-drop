import { useState } from 'react'
import { notifyChange } from '../api'
import { request } from '../api/http'
import { uploadAsset } from '../api/assets'
import { money, useAction } from '../payments/PaymentPanel'
import { Amount } from '../shop/Services'
import { canDecline, checklist, type Status, type View } from './model'
import { FeeBreakdown } from './shared'
import { UploadSlot } from './UploadSlot'
import { PdfSender } from './PdfSender'

type Props = { v: View; path: string; staff: boolean; update: (next: View) => void }

export function ApplicationActions({ v, path, staff, update }: Props) {
  const d = v.details!
  const s = v.status
  const pdfOnly = d.applicant == null
  const { busy, issue, run } = useAction()
  const [checked, verify] = useState(false)
  const [note, setNote] = useState('')
  const [reference, setReference] = useState('')
  const [fees, setFees] = useState(v.fees)
  const [file, choose] = useState<File>()
  const [slot, setSlot] = useState(pdfOnly ? 'bundle' : '')
  const docs = pdfOnly ? [] : checklist(v.form, d.answers).filter((x) => x.need !== 'VERIFY')
  const requested = docs.find((x) => x.slot === d.requestedSlot)
  const mayReplace = (s === 'CHECKING' || s === 'PREPARED') && (pdfOnly || docs.length > 0)
  function done(next: View) {
    update(next)
    notifyChange()
  }
  function send(
    action: Status | 'replace' | 'correct' | 'approve' | 'cancel',
    fields: object = {},
  ) {
    void run(async () => {
      const extra =
        action === 'replace' && file
          ? { slot: d.requestedSlot, document: await uploadAsset(file, 'FORM', v.shop.slug) }
          : action === 'COMPLETED' && file
            ? { acknowledgement: await uploadAsset(file, 'ACK') }
            : {}
      done(
        await request<View>(path + (staff ? '' : '/' + action), {
          method: 'POST',
          body: {
            expectedAt: v.changedAt,
            ...(staff ? { status: action } : {}),
            ...fields,
            ...extra,
          },
        }),
      )
    })
  }

  return (
    <fieldset disabled={busy} className="request-actions pd-stack">
      {staff ? (
        <>
          {s === 'NEW' && (
            <button type="button" className="btn primary" onClick={() => send('CHECKING')}>
              Check documents
            </button>
          )}
          {s === 'CHECKING' && (
            <form
              className="pd-stack"
              onSubmit={(e) => {
                e.preventDefault()
                send('PREPARED', { fees })
              }}
            >
              <div className="fa-grid">
                {(['portal', 'shop', 'extras'] as const).map((k) => (
                  <Amount
                    key={k}
                    label={k}
                    value={fees[k]}
                    change={(n) => setFees({ ...fees, [k]: n })}
                  />
                ))}
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={fees.portalPaid}
                  disabled={v.fees.portalPaid}
                  onChange={(e) => setFees({ ...fees, portalPaid: e.target.checked })}
                />{' '}
                Already paid to portal
              </label>
              {fees.extras > 0 && (
                <input
                  placeholder="Explain extra fees"
                  required
                  maxLength={150}
                  value={fees.extrasNote || ''}
                  onChange={(e) => setFees({ ...fees, extrasNote: e.target.value })}
                />
              )}
              <FeeBreakdown fees={fees} />
              <button className="btn primary">Save prepared form</button>
            </form>
          )}
          {s === 'PREPARED' && (
            <button type="button" className="btn primary" onClick={() => send('REVIEW')}>
              Send for customer review
            </button>
          )}
          {s === 'APPROVED' && (
            <>
              <p>
                Submit on the official portal with the customer. Record the reference after
                submission.
              </p>
              <input
                placeholder="Official reference number"
                maxLength={100}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
              <button
                type="button"
                className="btn primary"
                disabled={!reference.trim()}
                onClick={() => send('SUBMITTED', { reference })}
              >
                Record portal submission
              </button>
            </>
          )}
          {s === 'SUBMITTED' && (
            <>
              <label>
                Acknowledgement (optional)
                <input
                  type="file"
                  accept="image/png,image/jpeg,application/pdf"
                  onChange={(e) => choose(e.target.files?.[0])}
                />
              </label>
              <button type="button" className="btn primary" onClick={() => send('COMPLETED')}>
                Complete application
              </button>
            </>
          )}
          {s === 'REVIEW' && <p>Waiting for the applicant’s approval.</p>}
          {s === 'NEEDS_DOCUMENT' && (
            <p>{pdfOnly ? 'Waiting for a replacement PDF.' : 'Waiting for ' + requested?.label}</p>
          )}
          {canDecline(s) && (
            <details className="request-secondary">
              <summary>
                {mayReplace ? 'Request a replacement or decline' : 'Decline request'}
              </summary>
              <div className="pd-stack">
                <textarea
                  aria-label="Reason"
                  placeholder="Message or reason for the customer"
                  value={note}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                />
                {mayReplace && (
                  <>
                    {!pdfOnly && (
                      <select
                        aria-label="Requested document"
                        value={slot}
                        onChange={(e) => setSlot(e.target.value)}
                      >
                        <option value="">Choose a document</option>
                        {docs.map((x) => (
                          <option key={x.slot} value={x.slot}>
                            {x.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      className="btn outline"
                      disabled={!slot || !note.trim()}
                      onClick={() => send('NEEDS_DOCUMENT', { note, slot })}
                    >
                      {pdfOnly ? 'Request replacement PDF' : 'Request replacement'}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="textlink danger"
                  disabled={!note.trim()}
                  onClick={() => confirm('Reject this application?') && send('REJECTED', { note })}
                >
                  Reject with reason
                </button>
              </div>
            </details>
          )}
        </>
      ) : (
        <>
          {s === 'NEEDS_DOCUMENT' && pdfOnly && (
            <PdfSender
              shop={v.shop}
              maxMB={v.maxFileMB}
              replacement
              submit={async (document, _key, signal) => {
                done(
                  await request<View>(path + '/replace', {
                    method: 'POST',
                    signal,
                    body: { expectedAt: v.changedAt, slot: d.requestedSlot, document },
                  }),
                )
              }}
            />
          )}
          {s === 'NEEDS_DOCUMENT' && requested && (
            <>
              <UploadSlot doc={requested} limit={v.maxFileMB} file={file} choose={choose} />
              <button
                type="button"
                className="btn primary"
                disabled={!file}
                onClick={() => send('replace')}
              >
                Send replacement
              </button>
            </>
          )}
          {s === 'REVIEW' && (
            <>
              <label className="bundle-permission">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => verify(e.target.checked)}
                />
                I checked the form and fees with the shop.
              </label>
              <button
                type="button"
                className="btn primary"
                disabled={!checked}
                onClick={() => send('approve')}
              >
                Approve {money(v.payable)}
              </button>
              <details>
                <summary>Request a correction</summary>
                <div className="pd-stack">
                  <textarea
                    placeholder="What should change?"
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn outline"
                    disabled={!note.trim()}
                    onClick={() => send('correct', { note })}
                  >
                    Request correction
                  </button>
                </div>
              </details>
            </>
          )}
          {canDecline(s) && (
            <button
              type="button"
              className="textlink danger"
              onClick={() => confirm('Cancel this request?') && send('cancel')}
            >
              Cancel application
            </button>
          )}
        </>
      )}
      {busy && <small>Saving…</small>}
      {issue}
    </fieldset>
  )
}
