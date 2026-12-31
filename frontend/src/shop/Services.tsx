import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import {
  Check,
  Clock3,
  ClipboardList,
  Eye,
  History,
  Info,
  PackageCheck,
  Printer,
  ShieldCheck,
  UserRoundPlus,
} from 'lucide-react'
import { Rates } from '../pricing/Bill'
import { SettingsGuard, SettingsHeader } from './SettingsHeader'
import { notifyChange } from '../api'
import { request } from '../api/http'
import { useResource } from '../api/useResource'
import { uploadAsset } from '../api/assets'
import { Alert, Busy, Dialog, Title, useFeedback } from '../components/common'
import { message } from '../api/types'
import { paperSizes, type Shop } from '../model'
import { money, PrivateFile, useAction } from '../payments/PaymentPanel'
import { services, type Rate, type Pricing, type Extra, type Service } from '../pricing/pricing'
import { useShop } from './context'

type Settings = Pricing & { card: { paused?: boolean }; upiId: string | null; hasQr: boolean }
const url = '/shop/services'
export function Services() {
  const { member } = useShop()
  return member.role === 'OWNER' ? <Owner /> : <Navigate to="/dashboard" replace />
}
function Owner() {
  const data = useResource(url, () => request<Settings>(url))
  // A background refresh can bring in another tab's save. Keep the draft on its original revision.
  const [editing, pin] = useState<Settings>()
  if (!data.value)
    return data.error ? (
      <Alert retry={data.reload}>{message(data.error)}</Alert>
    ) : (
      <Busy>Loading services…</Busy>
    )
  const initial = editing ?? data.value
  return (
    <Editor
      key={initial.version}
      initial={initial}
      pin={pin}
      stale={initial.version !== data.value.version}
      saved={(next) => {
        pin(undefined)
        data.set(next)
      }}
    />
  )
}
function sameTier(a: Rate, b: Rate) {
  return (
    a.paper === b.paper &&
    a.color === b.color &&
    a.sides === b.sides &&
    a.fromCopies === b.fromCopies
  )
}
function ratesFor(shop: Shop, all = false): Rate[] {
  const rates: Rate[] = []
  for (const paper of all ? paperSizes : shop.sizes)
    for (const color of ['BLACK_AND_WHITE', 'COLOUR'] as const)
      for (const sides of ['SINGLE', 'DOUBLE'] as const) {
        if (!all && ((!shop.colour && color === 'COLOUR') || (!shop.duplex && sides === 'DOUBLE')))
          continue
        rates.push({ paper, color, sides, basis: 'PAGE', fromCopies: 1, price: NaN })
      }
  return rates
}
export function Amount({
  label,
  value,
  change,
}: {
  label: string
  value: number
  change: (n: number) => void
}) {
  return (
    <label>
      {label} ₹
      <input
        required
        type="number"
        min="0"
        step=".01"
        defaultValue={Number.isFinite(value) ? value / 100 : ''}
        onChange={(e) =>
          change(e.target.validity.valid ? Math.round(e.target.valueAsNumber * 100) : NaN)
        }
      />
    </label>
  )
}
function Editor({
  initial,
  saved,
  pin,
  stale,
}: {
  initial: Settings
  saved: (v: Settings) => void
  pin: (v: Settings | undefined) => void
  stale: boolean
}) {
  const { shop } = useShop(),
    feedback = useFeedback(),
    { busy, issue, run } = useAction()
  const baseRates = ratesFor(shop)
  // Paper options can change while prices are paused. New combinations start blank.
  const [draft] = useState(() => ({
    ...initial.card,
    rates: [
      ...initial.card.rates,
      ...baseRates.filter((r) => !initial.card.rates.some((t) => sameTier(r, t))),
    ],
  }))
  const [card, set] = useState(draft),
    [qr, setQr] = useState<File>(),
    [remove, setRemove] = useState(false)
  const { rates, extras } = card
  const isBase = (r: Rate) =>
    baseRates.some((t) => sameTier(r, t)) && rates.find((t) => sameTier(t, r)) === r
  const wasEnabled = !!initial.card.rates.length && !initial.card.paused
  const [enabled, publish] = useState(wasEnabled)
  const [confirm, setConfirm] = useState<'free' | 'pause'>()
  const [rowVersion, reindex] = useState(0)
  const navigate = useNavigate()
  const { hash } = useLocation()
  const payments = hash === '#payments'
  const [size, choose] = useState(shop.sizes[0])
  const papers = paperSizes.filter((p) => rates.some((r) => r.paper === p))
  const selected = papers.includes(size) ? size : papers[0]
  const [upi, setUpi] = useState(initial.upiId || '')
  const [validation, showValidation] = useState('')
  const printChanges =
    JSON.stringify([rates, extras, card.urgentFee]) !==
    JSON.stringify([draft.rates, draft.extras, draft.urgentFee])
  const changed =
    enabled !== wasEnabled ||
    printChanges ||
    card.formFee !== initial.card.formFee ||
    upi !== (initial.upiId ?? '') ||
    !!qr ||
    remove
  useEffect(() => pin(changed ? initial : undefined), [changed, initial, pin])
  const free = rates.filter(
    (r) =>
      r.price === 0 &&
      (!wasEnabled ||
        !initial.card.rates.some(
          (old) => sameTier(r, old) && old.basis === r.basis && old.price === 0,
        )),
  )
  const invalid = rates.find(
    (r, index) =>
      !Number.isInteger(r.fromCopies) ||
      rates.findIndex((t) => sameTier(t, r)) !== index ||
      r.fromCopies < 1 ||
      r.fromCopies > 99 ||
      !Number.isFinite(r.price) ||
      r.price < 0,
  )
  const invalidFee =
    extras.some((x) => !Number.isFinite(x.price) || x.price < 0) ||
    (card.urgentFee != null && (!Number.isFinite(card.urgentFee) || card.urgentFee < 0))
  const preview = enabled ? card : { rates: [], extras: [], urgentFee: null, formFee: card.formFee }
  function toggle(on: boolean) {
    showValidation('')
    publish(on)
  }
  function save(confirmed = false) {
    setConfirm(undefined)
    if (busy || stale) return
    if (
      (enabled && (invalid || invalidFee)) ||
      !Number.isFinite(card.formFee) ||
      card.formFee < 0
    ) {
      if (payments) void navigate('/dashboard/settings/services')
      if (enabled && invalid) {
        choose(invalid.paper)
        showValidation(
          'Enter a valid rate and copy count for every option on ' +
            invalid.paper +
            '. Enter 0 only for free printing.',
        )
      } else showValidation('Enter a valid amount for each fee under Print rates.')
      return
    }
    showValidation('')
    if (!confirmed && enabled && free.length) return setConfirm('free')
    if (!confirmed && !enabled && (wasEnabled || printChanges)) return setConfirm('pause')
    const settings = {
      ...initial,
      card: { ...preview, paused: !enabled && initial.card.rates.length > 0 },
      upiId: upi.trim() || null,
    }
    void run(async () => {
      const claim = qr ? await uploadAsset(qr, 'QR') : null
      const next = await request<Settings>(url, {
        method: 'PUT',
        body: {
          settings,
          qr: claim,
          removeQr: remove,
          confirmFreeRates: confirmed && enabled && !!free.length,
        },
      })
      saved(next)
      notifyChange()
      feedback('Rates and services saved')
    })
  }
  function patch(i: number, p: Partial<Rate>) {
    set({ ...card, rates: rates.map((r, k) => (k === i ? { ...r, ...p } : r)) })
  }
  function extra(service: Service, p?: Partial<Extra>) {
    const rest = extras.filter((x) => x.service !== service)
    set({
      ...card,
      extras: p
        ? [
            ...rest,
            {
              service,
              price: 0,
              unit: 'DOCUMENT',
              ...extras.find((x) => x.service === service),
              ...p,
            },
          ]
        : rest,
    })
  }
  return (
    <>
      <Title text={payments ? 'Payments & team' : 'Print rates'} />
      {changed && <SettingsGuard changed pending={busy} />}
      {confirm && (
        <Dialog
          title={confirm === 'free' ? 'Publish free print rates?' : 'Pause print prices?'}
          close={() => setConfirm(undefined)}
        >
          {confirm === 'free' ? (
            <div className="pd-stack">
              <p>These options will cost ₹0. The shop won’t collect a print charge for them.</p>
              <ul className="free-rates">
                {free.map((r, i) => (
                  <li key={i}>
                    {r.paper} · {r.color === 'COLOUR' ? 'Colour' : 'B&W'} ·{' '}
                    {r.sides === 'DOUBLE' ? 'Double' : 'Single'} · {r.fromCopies}+ copies
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p>
              Customers will ask at the counter. Your last saved rates, tiers and extras will stay
              private. {printChanges && 'Unsaved print rate and extra changes will be discarded.'}
            </p>
          )}
          <div className="ask-btns">
            <button type="button" className="btn outline" onClick={() => setConfirm(undefined)}>
              Keep editing
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={stale}
              onClick={() => save(true)}
            >
              {confirm === 'free' ? 'Publish free rates' : 'Pause prices'}
            </button>
          </div>
        </Dialog>
      )}
      <SettingsHeader>
        <button className="btn primary" type="submit" form="services" disabled={busy || stale}>
          <Check size={16} />
          {busy ? 'Saving…' : 'Save services'}
        </button>
      </SettingsHeader>
      <div className={payments ? 'settings-split' : ''}>
        <form
          id="services"
          className="pd-stack rate-form"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          {issue}
          {stale && (
            <Alert>
              Services changed in another tab.{' '}
              <button type="button" className="textlink" onClick={() => pin(undefined)}>
                Discard edits and reload
              </button>
            </Alert>
          )}
          {validation && <Alert>{validation}</Alert>}
          {!payments && (
            <div className="settings-split">
              <fieldset disabled={busy} className="pd-card pd-stack">
                <div className="between">
                  <h2>Print rates</h2>
                  <span className={enabled ? 'tag ok' : 'tag'}>{enabled ? 'Enabled' : 'Off'}</span>
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => toggle(e.target.checked)}
                  />{' '}
                  Publish prices and estimates
                </label>
                {!enabled ? (
                  <p>
                    Customers will ask at the counter for print prices.{' '}
                    {initial.card.rates.length > 0 &&
                      'Your saved rates and extras stay private until you publish them again.'}
                  </p>
                ) : (
                  <>
                    <div className="paper-tabs" role="group" aria-label="Paper rates">
                      {papers.map((p) => (
                        <button
                          key={p}
                          type="button"
                          aria-pressed={p === selected}
                          onClick={() => choose(p)}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                    <p>
                      Enter a rate for each paper and print option. Enter 0 only for free printing.
                      Add tiers for larger orders.
                    </p>
                  </>
                )}
                {enabled &&
                  rates.map(
                    (r, i) =>
                      r.paper === selected && (
                        <div
                          className="pd-rate"
                          key={[rowVersion, r.paper, r.color, r.sides, i].join('-')}
                        >
                          <strong>
                            <i className={r.color === 'COLOUR' ? 'colour' : ''} />
                            {r.color === 'COLOUR' ? 'Colour' : 'B&W'}{' '}
                            <span>{r.sides === 'DOUBLE' ? 'Double' : 'Single'}</span>
                          </strong>
                          <label>
                            From copies
                            <input
                              type="number"
                              min="1"
                              readOnly={isBase(r)}
                              max="99"
                              required
                              value={r.fromCopies || ''}
                              onChange={(e) => patch(i, { fromCopies: +e.target.value })}
                            />
                          </label>
                          <label>
                            Per
                            <select
                              value={r.basis}
                              onChange={(e) => patch(i, { basis: e.target.value as Rate['basis'] })}
                            >
                              <option value="PAGE">Printed page</option>
                              <option value="SHEET">Sheet</option>
                            </select>
                          </label>
                          <Amount
                            label="Rate"
                            value={r.price}
                            change={(price) => patch(i, { price })}
                          />
                          <button
                            className="textlink"
                            type="button"
                            onClick={() =>
                              set({
                                ...card,
                                rates: [
                                  ...rates,
                                  { ...r, fromCopies: Math.min(99, r.fromCopies + 1) },
                                ],
                              })
                            }
                          >
                            Add tier
                          </button>
                          <button
                            className="textlink"
                            type="button"
                            disabled={isBase(r)}
                            onClick={() => {
                              reindex(rowVersion + 1)
                              set({ ...card, rates: rates.filter((_, k) => k !== i) })
                            }}
                          >
                            Remove
                          </button>
                        </div>
                      ),
                  )}
                {enabled && (
                  <>
                    <button
                      type="button"
                      className="btn outline"
                      onClick={() =>
                        set({
                          ...card,
                          rates: [
                            ...rates,
                            ...ratesFor(shop, true).filter(
                              (r) => !rates.some((t) => sameTier(r, t)),
                            ),
                          ],
                        })
                      }
                    >
                      Include other paper & print options
                    </button>
                    <div className="panel-tip">
                      <Info size={16} />
                      Double-sided prints can be billed per page or per physical sheet.
                    </div>
                  </>
                )}
              </fieldset>
              <fieldset disabled={busy} className="pd-card pd-stack fees">
                <h2>Finishing &amp; other fees</h2>
                {enabled && (
                  <>
                    {(Object.keys(services) as Service[]).map((s) => {
                      const x = extras.find((a) => a.service === s)
                      return (
                        <div className="fa-actions" key={s}>
                          <label>
                            <input
                              type="checkbox"
                              checked={!!x}
                              onChange={() => extra(s, x ? undefined : {})}
                            />{' '}
                            {services[s]}
                          </label>
                          {x && (
                            <>
                              <select
                                aria-label={services[s] + ' unit'}
                                value={x.unit}
                                onChange={(e) =>
                                  extra(s, { unit: e.target.value as Extra['unit'] })
                                }
                              >
                                {['DOCUMENT', 'COPY', 'ORDER'].map((u) => (
                                  <option key={u} value={u}>
                                    Per {u.toLowerCase()}
                                  </option>
                                ))}
                              </select>
                              <Amount
                                label={services[s]}
                                value={x.price}
                                change={(price) => extra(s, { price })}
                              />
                            </>
                          )}
                        </div>
                      )
                    })}
                    <label>
                      <input
                        type="checkbox"
                        checked={card.urgentFee != null}
                        onChange={(e) => set({ ...card, urgentFee: e.target.checked ? 0 : null })}
                      />{' '}
                      Offer urgent printing
                    </label>
                    {card.urgentFee != null && (
                      <Amount
                        label="Urgent fee"
                        value={card.urgentFee}
                        change={(urgentFee) => set({ ...card, urgentFee })}
                      />
                    )}
                  </>
                )}
                <Amount
                  label="Form-filling fee"
                  value={card.formFee}
                  change={(formFee) => set({ ...card, formFee })}
                />
                <div className="rate-preview">
                  {enabled && (invalid || invalidFee) ? (
                    <small>Complete all rates to preview customer prices.</small>
                  ) : (
                    <Rates
                      shop={{
                        ...shop,
                        pricing: { card: preview, version: initial.version },
                        uploadsPaused: false,
                      }}
                    >
                      <Eye size={16} />
                      Preview customer rates
                    </Rates>
                  )}
                </div>
              </fieldset>
            </div>
          )}
          {payments && (
            <fieldset disabled={busy} className="pd-card pd-stack">
              <div className="between">
                <h2>Shop payments</h2>
                <span className="tag ok">Direct to shop</span>
              </div>
              <p>Cash is always available. Check the QR payee before saving.</p>
              <label>
                UPI ID
                <input
                  name="upi"
                  value={upi}
                  onChange={(e) => setUpi(e.target.value)}
                  placeholder="shop@bank"
                />
              </label>
              {initial.hasQr && (
                <>
                  <PrivateFile path={url + '/payment-qr'} label="Check saved QR" />
                  <label>
                    <input
                      type="checkbox"
                      checked={remove}
                      disabled={!!qr}
                      onChange={(e) => setRemove(e.target.checked)}
                    />{' '}
                    Remove saved QR
                  </label>
                </>
              )}
              <label>
                Payment QR · JPG or PNG up to 5 MB
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  onChange={(e) => {
                    setQr(e.target.files?.[0])
                    setRemove(false)
                  }}
                />
              </label>
              {qr && (
                <div className="between">
                  <span>Selected · {qr.name}</span>
                  <button
                    type="button"
                    className="textlink"
                    onClick={(e) => {
                      setQr(undefined)
                      const file =
                        e.currentTarget.form?.querySelector<HTMLInputElement>('input[type=file]')
                      if (file) file.value = ''
                    }}
                  >
                    Clear QR
                  </button>
                </div>
              )}
              <div className="panel-tip">
                <ShieldCheck size={17} />
                Verify the payee name in your UPI app. Staff must confirm each UPI or cash payment.
              </div>
            </fieldset>
          )}
        </form>
        {payments && <Staff />}
      </div>
    </>
  )
}
function Staff() {
  const { member } = useShop()
  const path = '/shop/staff',
    list = useResource(path, () => request<{ accountId: string; id: string }[]>(path)),
    { busy, run, issue } = useAction()
  const [account, set] = useState('')
  return (
    <section className="pd-card pd-stack">
      <h2>Team access</h2>
      <div className="staff-person">
        <span className="avatar">{member.name.slice(0, 2).toUpperCase()}</span>
        <b>
          {member.name}
          <small>Owner</small>
        </b>
      </div>
      <label>
        Chetqn account ID
        <input value={account} onChange={(e) => set(e.target.value)} />
      </label>
      <button
        className="btn outline"
        disabled={busy || !account.trim()}
        onClick={() =>
          run(async () => {
            await request(path, { method: 'POST', body: { accountId: account.trim() } })
            set('')
            await list.reload()
          })
        }
      >
        <UserRoundPlus size={16} /> Add staff
      </button>
      {issue}
      {!!list.error && <Alert retry={list.reload}>{message(list.error)}</Alert>}
      {list.value?.map((m) => (
        <div className="between staff-person" key={m.id}>
          <span className="avatar">{m.accountId.slice(0, 2).toUpperCase()}</span>
          <b className="grow">
            {m.accountId}
            <small>Staff</small>
          </b>
          <button
            className="textlink"
            disabled={busy}
            onClick={() => {
              if (confirm('Remove staff access for ' + m.accountId + '?'))
                void run(async () => {
                  await request(path + '/' + m.id, { method: 'DELETE' })
                  await list.reload()
                })
            }}
          >
            Remove staff
          </button>
        </div>
      ))}
      <div className="panel-tip">
        <ShieldCheck size={16} />
        Only the owner can change rates, team access and shop settings.
      </div>
    </section>
  )
}

interface DaySummary {
  prints: number
  forms: number
  collected: number
  ready: number
  cash: number
  upi: number
  pending: number
  unpaid: number
  adjustments: number
}

export function Today() {
  const path = '/shop/day'
  const { value: v, error, reload } = useResource(path, () => request<DaySummary>(path), true)
  const day = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date())
  const received = v ? v.cash + v.upi : 0
  return (
    <section className="today">
      <Title text="Today" />
      <div className="between">
        <div>
          <h1>Today</h1>
          <p>{day} · India time</p>
        </div>
        <Link className="btn outline small" to="/dashboard/history">
          <History size={17} />
          Order history
        </Link>
      </div>
      {!!error && <Alert retry={reload}>{message(error)}</Alert>}
      {!v && !error && <Busy>Checking today’s totals…</Busy>}
      {v && (
        <>
          <div className="daily-stats">
            {(
              [
                ['Print orders', Printer, v.prints, 'Today'],
                ['Form requests', ClipboardList, v.forms, 'Today'],
                ['Collected', PackageCheck, v.collected, 'Print orders'],
                ['Ready', Clock3, v.ready, 'Awaiting pickup'],
              ] as const
            ).map(([label, Icon, count, caption]) => (
              <div key={label} className="box">
                <span>
                  <Icon size={21} />
                </span>
                <div>
                  <p>{label}</p>
                  <b>{count}</b>
                  <small>{caption}</small>
                </div>
              </div>
            ))}
          </div>
          <div className="settings-split">
            <section className="box receipts">
              <div className="between">
                <h2>Payment mix</h2>
                <span className="tag ok">
                  <Check size={14} />
                  Confirmed
                </span>
              </div>
              <div
                className="mix-graph"
                style={{
                  background: received
                    ? 'conic-gradient(#3267c4 ' + (100 * v.upi) / received + '%, #ff8d4c 0)'
                    : 'var(--pale)',
                }}
              >
                <div>
                  <b>{money(received)}</b>
                  <small>Received today</small>
                </div>
              </div>
              <div className="mix-label">
                <span />
                UPI<b>{money(v.upi)}</b>
              </div>
              <div className="mix-label">
                <span />
                Cash<b>{money(v.cash)}</b>
              </div>
            </section>
            <section className="box balance">
              <div className="between">
                <h2>Outstanding balance</h2>
                <span className={'tag' + (v.unpaid ? ' due' : ' ok')}>{v.unpaid} unpaid</span>
              </div>
              <strong>{money(v.pending)}</strong>
              <p>Pending across active and past orders</p>
              <div className="panel-tip">
                <Info size={17} />
                Pending payments carry over. Only confirmed payments count toward today’s receipts.
              </div>
              <div className="between">
                <div>
                  <b>Adjustments</b>
                  <p>Notes added today</p>
                </div>
                <b>{v.adjustments}</b>
              </div>
              <div className="today-links">
                <Link className="btn outline" to="/dashboard">
                  <Printer size={17} />
                  Print orders
                </Link>
                <Link className="btn outline" to="/dashboard/applications">
                  <ClipboardList size={17} />
                  Form requests
                </Link>
              </div>
            </section>
          </div>
        </>
      )}
    </section>
  )
}
