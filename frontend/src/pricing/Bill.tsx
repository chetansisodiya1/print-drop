import { useState, type ReactNode } from 'react'
import { Clock3, Pencil, ReceiptText, MessageCircle } from 'lucide-react'
import { money, useAction } from '../payments/PaymentPanel'
import { request } from '../api/http'
import { notifyChange } from '../api'
import { Dialog } from '../components/common'
import { received, printable, type Job, type PublicShop, type Tracking } from '../model'
import { services, type Estimate } from './pricing'
export function Rates({ shop, children }: { shop: PublicShop; children?: ReactNode }) {
  const [open, set] = useState(false)
  const { rates, extras, urgentFee } = shop.pricing.card
  return (
    <>
      <button type="button" className="textlink" onClick={() => set(true)}>
        {children ?? 'View print rates'}
      </button>
      {open && (
        <Dialog title="Print rates" close={() => set(false)}>
          <div className="pd-stack">
            <p>
              {shop.sizes.join(', ')} · {shop.colour ? 'B&W and colour' : 'B&W'} ·{' '}
              {shop.duplex ? 'Single or double-sided' : 'Single-sided'}
            </p>
            {!rates.length && <p>Ask at the counter for prices.</p>}
            {rates
              .filter(
                (r) =>
                  shop.sizes.includes(r.paper) &&
                  (shop.duplex || r.sides === 'SINGLE') &&
                  (shop.colour || r.color === 'BLACK_AND_WHITE'),
              )
              .map((r, i) => (
                <div className="between" key={i}>
                  <span>
                    {r.paper} · {r.color === 'COLOUR' ? 'Colour' : 'B&W'} · {r.sides.toLowerCase()}{' '}
                    · {r.fromCopies}+
                  </span>
                  <b>
                    {money(r.price)}/{r.basis.toLowerCase()}
                  </b>
                </div>
              ))}
            {extras.map((x) => (
              <div key={x.service}>
                {services[x.service]} · {money(x.price)} per {x.unit.toLowerCase()}
              </div>
            ))}
            {urgentFee != null && <p>Urgent · {money(urgentFee)}</p>}
          </div>
        </Dialog>
      )}
    </>
  )
}
export function Breakdown({ value, title = 'Estimate' }: { value: Estimate; title?: string }) {
  return (
    <div className="pd-stack price-breakdown">
      {value.priced &&
        value.lines.map((l, i) => (
          <div key={i}>
            <div className="between">
              <span>{l.label}</span>
              <b>{l.available ? money(l.amount) : 'Unavailable'}</b>
            </div>
            <small>
              {l.reason ||
                (l.quantity * l.unitPrice === l.amount
                  ? l.quantity + ' × ' + money(l.unitPrice)
                  : 'Revised amount')}
            </small>
          </div>
        ))}
      <div className="between">
        <strong>{title}</strong>
        <strong>{value.priced ? money(value.total) : 'Ask at counter'}</strong>
      </div>
    </div>
  )
}
export function Bill({
  job,
  token,
  reload,
}: {
  job: Job | Tracking
  token?: string
  reload: () => void
}) {
  const { busy, issue, run } = useAction()
  const [edit, setEdit] = useState(false)
  const [counter, setCounter] = useState(false)
  const q = job.quote
  if (!q) return null
  if (!('id' in job) && !q.estimate.priced && !q.revised && !(q.readyAt && printable(job.status)))
    return null
  const staff = 'id' in job,
    base = staff ? '/shop/jobs/' + job.id : '/public/track/' + encodeURIComponent(token!)
  function post(path: string, body: unknown) {
    return run(async () => {
      await request(base + '/' + path, { method: 'POST', body })
      setEdit(false)
      setCounter(false)
      notifyChange()
      reload()
    })
  }
  const waiting = q.revised && !q.approval && job.status === 'SUBMITTED'
  const submitted = job.status === 'SUBMITTED'
  const whatsapp = staff && job.status === 'READY_FOR_PICKUP' && job.contact
  if (staff && !submitted && !q.estimate.priced && !q.revised && !whatsapp) return null
  const breakdown = (
    <>
      {q.urgent && !staff && <strong className="urgent">Urgent requested</strong>}
      {q.estimate.priced && (
        <Breakdown
          value={q.estimate}
          title={q.revised ? 'Original estimate' : q.approval ? 'Final amount' : 'Estimate'}
        />
      )}
      {q.revised && (
        <>
          <p className="revision-reason">{q.reason}</p>
          <Breakdown value={q.revised} title={q.approval ? 'Approved total' : 'Revised total'} />
          {q.approval && (
            <small>
              Approved by {q.approval.toLowerCase()} · {new Date(q.approvedAt!).toLocaleString()}
            </small>
          )}
        </>
      )}
    </>
  )
  return (
    <section className={'bill pd-stack' + (staff ? '' : ' pd-card')}>
      {staff && submitted && !q.revised ? (
        <div className="estimate-head">
          <div>
            <strong>{q.estimate.priced ? 'Estimated total' : 'Price at counter'}</strong>
            {q.estimate.priced && (
              <small>
                {q.estimate.lines.length === 1
                  ? q.estimate.lines[0].quantity + ' × ' + money(q.estimate.lines[0].unitPrice)
                  : q.estimate.lines.length + ' items including extras'}
              </small>
            )}
          </div>
          <button type="button" className="textlink" onClick={() => setEdit(true)}>
            <ReceiptText size={15} />
            Review items &amp; price
          </button>
          {q.estimate.priced && <b>{money(q.estimate.total)}</b>}
        </div>
      ) : staff && !submitted ? (
        (q.estimate.priced || q.revised) && (
          <details className="order-breakdown">
            <summary>Price breakdown</summary>
            {breakdown}
          </details>
        )
      ) : (
        breakdown
      )}
      {waiting && (
        <>
          {!staff && q.estimate.priced && (
            <div className="revision-difference">
              <strong>
                {money(q.estimate.total)} → {money(q.revised!.total)}
              </strong>
              <span>
                {q.estimate.total === q.revised!.total
                  ? 'Total unchanged'
                  : money(Math.abs(q.estimate.total - q.revised!.total)) +
                    (q.estimate.total > q.revised!.total ? ' less' : ' more')}
              </span>
            </div>
          )}
          {staff ? (
            <strong>Waiting for approval</strong>
          ) : (
            <p>Approve the new total to continue printing, or cancel the order.</p>
          )}
          <button
            disabled={busy}
            className="btn primary"
            onClick={() =>
              staff ? setCounter(true) : void post('approve', { revisionId: q.revisionId })
            }
          >
            {staff ? 'Record counter approval' : 'Approve ' + money(q.revised!.total)}
          </button>
        </>
      )}
      {staff && counter && waiting && q.revised && (
        <Dialog title="Record counter approval?" busy={busy} close={() => setCounter(false)}>
          <p>
            Confirm that the customer agreed to the revised total of{' '}
            <strong>{money(q.revised.total)}</strong> for {job.code}.
          </p>
          {issue}
          <div className="ask-btns">
            <button className="btn outline" disabled={busy} onClick={() => setCounter(false)}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => void post('counter-approval', { revisionId: q.revisionId })}
            >
              Confirm approval
            </button>
          </div>
        </Dialog>
      )}
      {edit && staff && job.status === 'SUBMITTED' && !q.revised && (
        <Dialog
          className="price-editor"
          busy={busy}
          title="Review items & price"
          close={() => setEdit(false)}
        >
          <form
            className="pd-stack"
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              void post('review', {
                reason: data.get('reason'),
                edits: q.estimate.lines.map((l) => ({
                  id: l.id,
                  available: data.has('yes' + l.id),
                  amount: Math.round(Number(data.get('price' + l.id)) * 100),
                  reason: data.get('why' + l.id),
                })),
              })
            }}
          >
            {q.estimate.lines.map((l) => (
              <div className="pd-stack" key={l.id}>
                <label>
                  <input type="checkbox" name={'yes' + l.id} defaultChecked /> {l.label}
                </label>
                <label>
                  Amount ₹
                  <input
                    type="number"
                    required
                    min="0"
                    step=".01"
                    defaultValue={l.amount / 100}
                    name={'price' + l.id}
                  />
                </label>
                <input name={'why' + l.id} maxLength={160} placeholder="Reason if unavailable" />
              </div>
            ))}
            <label>
              Reason for changes
              <input name="reason" maxLength={240} />
            </label>
            <small>
              Uncheck unavailable items. Removing a document removes its dependent extras. Unchanged
              orders are accepted immediately.
            </small>
            {issue}
            <button disabled={busy} className="btn primary">
              Submit review
            </button>
          </form>
        </Dialog>
      )}
      {!staff && q.readyAt && printable(job.status) && (
        <p className="expected-ready">Expected ready · {received(q.readyAt, true)}</p>
      )}
      {staff && job.contact && job.status === 'READY_FOR_PICKUP' && (
        <a
          className="btn outline"
          rel="noreferrer"
          target="_blank"
          href={
            'https://wa.me/91' +
            job.contact +
            '?text=' +
            encodeURIComponent('Your print order ' + job.code + ' is ready for pickup.')
          }
        >
          <MessageCircle size={17} />
          Open WhatsApp draft
        </a>
      )}
      {!edit && !counter && issue}
    </section>
  )
}

export function ReadyTime({
  job,
  reload,
  disabled,
}: {
  job: Job
  reload: () => void
  disabled: boolean
}) {
  const [edit, set] = useState(false)
  const { busy, issue, run } = useAction()
  const time = job.quote?.readyAt
  async function save(minutes: number) {
    await request('/shop/jobs/' + encodeURIComponent(job.id) + '/eta', {
      method: 'POST',
      body: { readyAt: minutes ? new Date(Date.now() + minutes * 60000).toISOString() : null },
    })
    set(false)
    notifyChange()
    reload()
  }
  return (
    <>
      <button
        className="textlink order-time"
        type="button"
        disabled={disabled}
        onClick={() => set(true)}
      >
        <Clock3 size={15} />
        {time ? 'Ready by ' + received(time, true) : 'Set ready time'} <Pencil size={13} />
      </button>
      {edit && (
        <Dialog title="Ready time" close={() => set(false)} busy={busy}>
          <form
            className="pd-stack"
            onSubmit={(event) => {
              event.preventDefault()
              const value = Number(new FormData(event.currentTarget).get('minutes'))
              void run(() => save(value))
            }}
          >
            <p>
              Give the customer a pickup estimate for {job.code}.{' '}
              {job.expiresAt && 'Choose a time before ' + received(job.expiresAt, true) + '.'}
            </p>
            <label>
              Ready in minutes
              <input
                name="minutes"
                required
                type="number"
                inputMode="numeric"
                min="1"
                max="119"
                defaultValue="15"
              />
            </label>
            {issue}
            <div className="between">
              {time && (
                <button
                  type="button"
                  className="textlink danger"
                  disabled={busy}
                  onClick={() => void run(() => save(0))}
                >
                  Clear time
                </button>
              )}
              <button className="btn primary" disabled={busy}>
                Update ready time
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  )
}
