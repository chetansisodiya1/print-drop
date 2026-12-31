import { useState } from 'react'
import {
  ArrowRight,
  Check,
  ExternalLink,
  Info,
  Pencil,
  Printer,
  ShieldCheck,
  Store,
} from 'lucide-react'
import { useNavigate } from 'react-router'
import { notifyChange } from '../api'
import { request } from '../api/http'
import type { PublicShop } from '../model'
import { Alert } from '../components/common'
import { money } from '../payments/PaymentPanel'
import {
  applicationPath,
  dateTime,
  labels,
  noticeOnly,
  paperForm,
  publicPath,
  regions,
  type Catalogue,
  type Definition,
  type Listing,
  type Slot,
} from './model'
import { Deadline, FormsBar, FormSymbol, OfficialLinks, useNow } from './shared'
import { PdfSender } from './PdfSender'

function conditionText(doc: Slot, form: Definition) {
  // Present every branch of the checklist without asking the customer to disclose their answers.
  const conditions: string[] = []
  let rule = doc.when
  while (rule && conditions.length < form.fields.length) {
    const { field, value } = rule
    conditions.unshift(field === 'APPLICATION_TYPE' ? value : labels[field] + ' · ' + value)
    rule = form.fields.find((q) => q.key === field)?.when ?? null
  }
  return conditions.join(' · ')
}

function DocumentList({ form, guidance }: { form: Definition; guidance: boolean }) {
  const [packed, mark] = useState<string[]>([])
  const groups = guidance
    ? [
        { name: 'Documents to check', docs: form.documents.filter((d) => d.need !== 'VERIFY') },
        {
          name: 'Keep handy at the counter',
          docs: form.documents.filter((d) => d.need === 'VERIFY'),
        },
      ]
    : [
        {
          name: 'Required documents',
          docs: form.documents.filter((d) => d.need === 'REQUIRED' && !d.when),
        },
        {
          name: 'If applicable',
          docs: form.documents.filter(
            (d) => d.need !== 'VERIFY' && (d.when || d.need === 'OPTIONAL'),
          ),
        },
        { name: 'Bring for verification', docs: form.documents.filter((d) => d.need === 'VERIFY') },
      ]
  if (!form.documents.length)
    return (
      <p>
        Check the official notice for the requirements in your area. The shop has no confirmed
        checklist yet.
      </p>
    )
  return (
    <div className="document-checklist">
      {groups.map((group) => {
        if (!group.docs.length) return null
        const count = group.docs.filter((doc) => packed.includes(doc.slot)).length
        return (
          <section key={group.name}>
            <div className="between checklist-heading">
              <h2>{group.name}</h2>
              <b aria-live="polite">
                {count} of {group.docs.length}
              </b>
            </div>
            <progress aria-label={group.name} value={count} max={group.docs.length} />
            <ul>
              {group.docs.map((doc) => {
                const checked = packed.includes(doc.slot)
                const condition = conditionText(doc, form)
                return (
                  <li key={doc.slot}>
                    <label>
                      <input
                        type="checkbox"
                        className="sr"
                        checked={checked}
                        aria-label={doc.label}
                        onChange={() =>
                          mark(
                            checked ? packed.filter((k) => k !== doc.slot) : [...packed, doc.slot],
                          )
                        }
                      />
                      <span aria-hidden="true" className="packing-box">
                        {checked && <Check size={15} />}
                      </span>
                      <span className="checklist-text">
                        <b>{doc.label}</b>
                        {condition && <small className="checklist-condition">{condition}</small>}
                        {doc.hint && <small>{doc.hint}</small>}
                        {!paperForm(form) &&
                          doc.need !== 'VERIFY' &&
                          (doc.maxKB || doc.formats.length < 3) && (
                            <small>
                              For the portal · {doc.formats.join(' / ')}
                              {doc.maxKB ? ' · Up to ' + doc.maxKB + ' KB' : ''}
                            </small>
                          )}
                      </span>
                    </label>
                    {doc.templateUrl && (
                      <a
                        className="textlink blank-form"
                        href={doc.templateUrl}
                        aria-label={'Open blank form for ' + doc.label}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open blank form <ExternalLink size={14} />
                      </a>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

type Props = {
  listing: Listing
  catalogue: Pick<Catalogue, 'formFee' | 'pricingVersion'>
  shop: PublicShop
  stale: boolean
  unavailable?: boolean
}
export function Checklist({ listing, catalogue, shop, stale, unavailable }: Props) {
  const { form, attribution, automaticSource } = listing
  const guide = !!attribution && form.kind === 'SCHOLARSHIP'
  const now = useNow()
  const navigate = useNavigate()
  const [mode, choose] = useState<'visit' | 'send'>()
  const [portalPaid, paid] = useState(false)
  const [sending, setSending] = useState(false)
  const version = listing.version + '-' + catalogue.pricingVersion
  const [snapshot, start] = useState<string>()
  const changed = !!snapshot && snapshot !== version
  const accepting =
    listing.window === 'OPEN' && !listing.paused && shop.open && !shop.uploadsPaused && !stale
  const acceptsFiles = form.documents.some((d) => d.need !== 'VERIFY')
  const visit = mode === 'visit'
  const preparing = mode === 'send'
  if (unavailable && !snapshot) return <FormsBar />
  function open(next?: 'visit' | 'send') {
    if (next === 'send' && !snapshot) start(version)
    choose(next)
    requestAnimationFrame(() => window.scrollTo(0, 0))
  }
  return (
    <article className={'form-checklist' + (visit ? ' form-visit' : '')}>
      {!preparing &&
        (visit ? (
          <FormsBar title="Bring to shop" back="Back to checklist" onBack={() => open()} />
        ) : (
          <FormsBar />
        ))}
      {visit && (
        <section className="visit-info">
          <div className="fa-compact">
            <h2>Visit the counter</h2>
            <p>Bring these documents with you. Nothing has been sent to the shop.</p>
          </div>
          <div className="row visit-shop">
            <span className="form-symbol">
              <Store size={22} />
            </span>
            <div className="fa-compact">
              <h3>{shop.name}</h3>
              <p>{shop.address}</p>
            </div>
          </div>
        </section>
      )}
      <div className="checklist-body" hidden={preparing && !changed}>
        <header className="listing-info">
          <div className="row">
            <FormSymbol kind={form.kind} />
            <div className="fa-compact">
              <h1>{form.post || form.name}</h1>
              {form.post && <strong>{form.name}</strong>}
              <small>
                {form.department} ·{' '}
                {(attribution?.areas ?? [form.region]).map((area) => regions[area]).join(', ')}
              </small>
              {attribution?.posts && (
                <small>{attribution.posts.toLocaleString('en-IN')} posts</small>
              )}
            </div>
          </div>
          {attribution?.dateExtended && (
            <small>Extension reported. Confirm the revised deadline.</small>
          )}
          <div className="listing-links">
            {!listing.paused && <Deadline at={form.closesAt} now={now} />}
            {attribution && !form.closesAt && <small>Deadline not confirmed</small>}
            {!unavailable && (
              <OfficialLinks form={form} attribution={attribution} publisher={automaticSource} />
            )}
          </div>
        </header>
        {listing.paused && (
          <Alert>Requests paused. Check the latest status on the official website.</Alert>
        )}
        {attribution && form.kind === 'VACANCY' && !snapshot ? (
          <>
            <p>{form.qualification}</p>
            <p className="vacancy-notice">
              This is a recruitment alert from {automaticSource}. Check the department notice for
              application dates and required documents. This shop has not confirmed the checklist
              yet.
            </p>
          </>
        ) : noticeOnly(form) && !snapshot ? (
          <p className="vacancy-notice">
            The document checklist is awaiting review. Open the official notice for dates,
            eligibility and documents. Uploads are off for this notice.
          </p>
        ) : (
          <>
            {guide && (
              <div className="vacancy-notice fa-compact">
                {attribution.amount && <strong>{attribution.amount}</strong>}
                <p>Check the official website before applying. Keep passwords and OTPs private.</p>
                {attribution.renewable && (
                  <p>
                    Renewals are supported. Check which requirements apply to new and returning
                    students.
                  </p>
                )}
              </div>
            )}
            <details className="listing-more" open={guide}>
              <summary>Eligibility, instructions &amp; fees</summary>
              <div className="fa-compact">
                {form.noticeNumber && <small>{form.noticeNumber}</small>}
                <p>{form.qualification}</p>
                {!(listing.window === 'INFORMATION' && form.kind === 'VACANCY') && (
                  <p>{form.instructions}</p>
                )}
                <p>{form.feesNote}</p>
                {form.portalFee != null && <small>Portal fee · {money(form.portalFee)}</small>}
                {!form.informationOnly && (
                  <small>Shop assistance · {money(catalogue.formFee)}</small>
                )}
              </div>
            </details>
            <DocumentList
              key={guide ? JSON.stringify(form.documents) : listing.version}
              form={form}
              guidance={guide}
            />
            <div className="visit-print">
              <b>{shop.name}</b> · {shop.address}
            </div>
            {listing.window === 'UPCOMING' && (
              <p>
                {form.opensAt
                  ? 'Applications open ' + dateTime(form.opensAt) + '.'
                  : 'Opening date to be confirmed.'}
              </p>
            )}
            {listing.window === 'CLOSED' && (
              <p>Applications are closed. This checklist is for reference.</p>
            )}
            {listing.window === 'INFORMATION' && !listing.paused && (
              <p>
                {guide
                  ? 'The shop will accept files once it confirms this checklist.'
                  : form.kind === 'VACANCY'
                    ? form.instructions
                    : 'Guidance only. Check the official portal before visiting.'}
              </p>
            )}
            {listing.window === 'OPEN' && !acceptsFiles && (
              <p>
                This service needs no document uploads. Complete identity checks yourself on the
                official portal.
              </p>
            )}
            {listing.window === 'OPEN' && !accepting && !unavailable && (
              <p>Online requests are paused. You can still use this checklist.</p>
            )}
            {visit && (
              <div className="notice visit-guidance">
                <Info size={17} /> Keep your originals and mobile phone handy for verification.
              </div>
            )}
          </>
        )}
      </div>
      {((!noticeOnly(form) && !(attribution && form.kind === 'VACANCY')) || snapshot) && (
        <div className="checklist-steps">
          <div id="checklist-next" hidden={!preparing}>
            {snapshot && (
              <>
                {changed && accepting && acceptsFiles && (
                  <Alert>
                    The shop updated its listing or fees. Check the new requirements and save your
                    PDF before starting again.
                    <button
                      type="button"
                      className="textlink"
                      disabled={sending}
                      onClick={() => {
                        paid(false)
                        start(version)
                      }}
                    >
                      Start again with updated details
                    </button>
                  </Alert>
                )}
                <PdfSender
                  key={snapshot}
                  shop={shop}
                  formName={form.post || form.name}
                  back={() => open()}
                  maxMB={shop.maxFileMB}
                  onSending={setSending}
                  disabled={!accepting || !acceptsFiles || changed || !preparing}
                  submit={async (pdf, key, signal) => {
                    const response = await request<{ trackingToken: string }>(
                      publicPath(shop.slug) + '/applications/pdf',
                      {
                        method: 'POST',
                        key,
                        signal,
                        body: {
                          formId: form.id,
                          version: listing.version,
                          pricingVersion: catalogue.pricingVersion,
                          pdf,
                          consent: true,
                          portalPaid,
                        },
                      },
                    )
                    notifyChange()
                    await navigate(applicationPath(response.trackingToken), { replace: true })
                  }}
                >
                  <dl className="fa-fees">
                    <div>
                      <dt>Shop assistance</dt>
                      <dd>{money(catalogue.formFee)}</dd>
                    </div>
                    <div>
                      <dt>Portal fee</dt>
                      <dd>
                        {portalPaid
                          ? 'Already paid'
                          : form.portalFee == null
                            ? 'To confirm'
                            : money(form.portalFee)}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        {form.portalFee == null && !portalPaid
                          ? 'Before portal fee'
                          : 'Estimated due to shop'}
                      </dt>
                      <dd>{money(catalogue.formFee + (portalPaid ? 0 : (form.portalFee ?? 0)))}</dd>
                    </div>
                  </dl>
                  {form.feesNote && <small>{form.feesNote}</small>}
                  {form.portalFee !== 0 && (
                    <label className="bundle-permission">
                      <input
                        type="checkbox"
                        checked={portalPaid}
                        onChange={(e) => paid(e.target.checked)}
                      />
                      I already paid the portal fee
                    </label>
                  )}
                  <small className="form-guidance">
                    <ShieldCheck size={16} /> Include only the requested documents. Keep passwords
                    and OTPs to yourself.
                  </small>
                </PdfSender>
              </>
            )}
          </div>
          <div className="checklist-choices" role="group" aria-label="How to use your documents">
            {visit && (
              <>
                <button type="button" className="btn primary" onClick={() => window.print()}>
                  <Printer size={18} />
                  Print or save checklist
                </button>
                <button type="button" className="textlink" onClick={() => open()}>
                  <Pencil size={16} /> Edit checklist
                </button>
              </>
            )}
            {snapshot && mode !== 'send' && (!accepting || !acceptsFiles) && (
              <button type="button" className="btn outline" onClick={() => open('send')}>
                Return to PDF
              </button>
            )}
            {accepting && acceptsFiles && !preparing && (
              <button
                className={'btn ' + (visit ? 'outline' : 'primary')}
                type="button"
                onClick={() => open('send')}
              >
                Send documents
                <ArrowRight size={18} />
              </button>
            )}
            {!visit && !unavailable && (!guide || form.documents.length > 0) && (
              <button
                className={preparing ? 'textlink' : 'btn outline'}
                type="button"
                disabled={sending}
                onClick={() => open('visit')}
              >
                <Store size={17} />
                Bring to shop
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  )
}
