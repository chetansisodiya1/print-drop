import { useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { Plus, Search, ClipboardCheck } from 'lucide-react'
import { notifyChange } from '../api'
import { request } from '../api/http'
import { useResource } from '../api/useResource'
import { message } from '../api/types'
import { Alert, Busy, Title } from '../components/common'
import { useAction } from '../payments/PaymentPanel'
import { useShop } from '../shop/context'
import { NoticeReader } from './NoticeReader'
import {
  day,
  dateTime,
  noticeOnly,
  type Updates,
  labels,
  regions,
  needs,
  type FormPage,
  type Definition,
  type Catalogue,
  type Listing,
  type Question,
  type Slot,
  type Key,
  type Format,
} from './model'
import { Deadline, OfficialLinks, useNow } from './shared'
import { matchesSearch, ownerKeywords, searchTerms } from './search'
import { cataloguePoll, useCatalogueLoader } from './useCatalogueLoader'
const url = '/shop/catalogue'
type Feed = {
  jobs: { title: string; link: string; published: string }[]
  refreshedAt: string | null
  stale: boolean
}
const blank: Definition = {
  id: '',
  kind: 'VACANCY',
  region: 'MP',
  name: '',
  department: '',
  post: null,
  noticeNumber: null,
  qualification: '',
  instructions: '',
  source: '',
  apply: '',
  verifiedOn: '',
  opensAt: null,
  closesAt: null,
  informationOnly: true,
  portalFee: null,
  feesNote: '',
  fields: [],
  documents: [],
}
const details = {
  id: 'Listing ID',
  name: 'Listing name',
  department: 'Department',
  post: 'Post',
  noticeNumber: 'Notice number',
  qualification: 'Eligibility',
  instructions: 'How to apply',
  source: 'Official notice link',
  apply: 'Application link',
  feesNote: 'Fee details',
  verifiedOn: 'Last verified',
} as const
type Detail = keyof typeof details

export function CatalogueEditor() {
  return useShop().member.role === 'OWNER' ? <Manage /> : <Navigate to="/dashboard" replace />
}
function needsReview(l: Listing) {
  return (
    l.published &&
    !!l.automaticSource &&
    l.window !== 'CLOSED' &&
    !l.paused &&
    (!!l.attribution || noticeOnly(l.form))
  )
}

function VacancyUpdates({ updates }: { updates: Updates }) {
  const [feed, show] = useState<Feed>()
  const { run, busy, issue } = useAction()
  const failed = updates.sources.filter((s) => s.stale && !s.stopped)
  const stopped = updates.sources.filter((s) => s.stopped)
  const reasons = {
    PAYMENT: 'Payment required',
    ACCESS: 'Public access denied',
    TERMS: 'Free use no longer confirmed',
    REDIRECT: 'Publisher redirected requests',
  }
  const waiting = updates.sources.some((s) => !s.checkedAt && !s.stopped)
  const summary = !updates.enabled
    ? 'Off'
    : stopped.length
      ? stopped.length + ' stopped · Free sources only'
      : failed.length
        ? 'Retrying ' + failed.map((s) => s.label).join(', ')
        : waiting
          ? 'Waiting for first check'
          : 'Up to date'
  return (
    <details className="vacancy-updates">
      <summary>
        Automatic vacancy updates &amp; scholarships <small>{summary}</small>
      </summary>
      <p>
        Only free sources are used. A stopped source stays off until the site operator checks its
        terms.
      </p>
      <ul>
        {updates.sources.map((source) => (
          <li key={source.label}>
            <b>
              {source.label}
              {source.leadsOnly && ' · Owner leads only'}
            </b>
            <small>
              {source.stopped
                ? 'Stopped · ' + reasons[source.stopped]
                : source.checkedAt
                  ? 'Checked ' + dateTime(source.checkedAt)
                  : 'No successful check yet'}
              {updates.enabled &&
                source.stale &&
                source.nextCheck &&
                ' · Retry ' + dateTime(source.nextCheck)}
            </small>
          </li>
        ))}
      </ul>
      <button
        className="textlink"
        disabled={busy}
        aria-expanded={!!feed}
        onClick={() =>
          feed
            ? show(undefined)
            : run(async () => show(await request<Feed>(url + '/discover', { method: 'POST' })))
        }
      >
        {feed ? 'Hide other leads' : 'Discover vacancies'}
      </button>
      {issue}
      {feed && (
        <div className="pd-stack vacancy-leads">
          <small>
            SarkariMap and IndGovtJobs · Owner only
            {feed.refreshedAt &&
              (feed.stale ? ' · Cached ' : ' · Checked ') + dateTime(feed.refreshedAt)}
            . Verify each lead on the department website before creating a listing.
          </small>
          {!feed.jobs.length && <p>No additional vacancy leads available.</p>}
          {feed.jobs.map((j) => (
            <a
              key={j.link}
              className="textlink"
              href={j.link}
              target="_blank"
              rel="noopener noreferrer"
            >
              {j.title}
            </a>
          ))}
        </div>
      )}
    </details>
  )
}
function Manage() {
  const load = useCatalogueLoader(url)
  const data = useResource(url, load, cataloguePoll)
  const { run, busy, issue } = useAction()
  const [editing, set] = useState<Listing | null>()
  const [review, filter] = useState(false)
  const [q, search] = useState('')
  const [limit, show] = useState(20)
  const now = useNow()
  const listings = data.value?.entries
  const index = useMemo(
    () =>
      (listings ?? [])
        .filter((listing) => listing.form.kind !== 'SERVICE')
        .map((listing) => ({ listing, words: ownerKeywords(listing) })),
    [listings],
  )
  function saved(catalogue: Catalogue) {
    data.set(catalogue)
    set(undefined)
    notifyChange()
  }
  if (editing !== undefined)
    return <Editor listing={editing} close={() => set(undefined)} saved={saved} />
  if (!data.value)
    return data.error ? (
      <Alert retry={data.reload}>{message(data.error)}</Alert>
    ) : (
      <Busy>Loading catalogue…</Busy>
    )
  const { updates } = data.value
  const pending = index.filter(({ listing }) => needsReview(listing)).length
  const { tokens } = searchTerms(q)
  const matches = index.filter(
    ({ listing, words }) => (!review || needsReview(listing)) && matchesSearch(words, tokens),
  )
  return (
    <div className="catalogue">
      <Title text="Catalogue" />
      <div className="desk-title">
        <div>
          <h1>Form catalogue</h1>
          <p>Review notices and document requirements before accepting PDFs.</p>
        </div>
        <div className="fa-actions">
          <button className="btn primary" onClick={() => set(null)}>
            <Plus size={16} />
            New listing
          </button>
          {(pending > 0 || review) && (
            <button
              className="btn outline"
              aria-pressed={review}
              onClick={() => {
                filter(!review)
                show(20)
                search('')
              }}
            >
              <ClipboardCheck size={16} />
              {review ? 'Show all listings' : 'Review notices (' + pending + ')'}
            </button>
          )}
        </div>
      </div>
      {updates && <VacancyUpdates updates={updates} />}
      {issue}
      {!!data.error && (
        <Alert retry={data.reload}>Check the latest catalogue before editing.</Alert>
      )}
      <section className="desk-table">
        <div className="desk-toolbar">
          <label className="search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Search catalogue"
              placeholder="Search catalogue"
              value={q}
              onChange={(e) => {
                search(e.target.value)
                show(20)
              }}
            />
          </label>
          <small>
            {matches.length === 1
              ? '1 listing'
              : matches.length.toLocaleString('en-IN') + ' listings'}
          </small>
        </div>
        {!!matches.length && (
          <div className="catalogue-head" aria-hidden="true">
            <span>Listing</span>
            <span>Last date</span>
            <span>Status &amp; source</span>
            <span>Checklist</span>
            <span />
          </div>
        )}
        {!matches.length && (
          <p className="form-empty" role="status">
            {review && !pending ? 'All notices reviewed.' : 'No matching listings.'}
          </p>
        )}
        {matches.slice(0, limit).map(({ listing: l }) => (
          <article className="listing-line" key={l.form.id}>
            <div>
              <h3>{l.form.post || l.form.name}</h3>
              <small>
                {l.form.post ? l.form.name + ' · ' : ''}
                {l.form.department} · {regions[l.form.region]}
              </small>
            </div>
            <div className="line-date">
              {l.form.closesAt ? (
                <Deadline at={l.form.closesAt} now={now} compact done={l.paused || !l.published} />
              ) : (
                '—'
              )}
            </div>
            <div className="line-source">
              <small
                className={
                  'listing-badge ' +
                  (!l.published || l.paused
                    ? 'off'
                    : needsReview(l)
                      ? 'review'
                      : l.window === 'OPEN'
                        ? 'active'
                        : '')
                }
              >
                {!l.published
                  ? 'Hidden'
                  : l.paused
                    ? 'Requests paused'
                    : needsReview(l)
                      ? 'Notice only'
                      : l.window}{' '}
                · {l.shopManaged ? 'Shop edition' : l.automaticSource || 'Default'}
                {l.automaticSource &&
                  l.shopManaged &&
                  (l.followsDates ? ' · Automatic dates' : ' · Shop dates')}
              </small>
              <OfficialLinks
                form={l.form}
                attribution={l.attribution}
                publisher={l.automaticSource}
              />
            </div>
            <span className="listing-docs">
              {l.form.documents.length
                ? l.form.documents.length +
                  (l.form.documents.length === 1 ? ' document' : ' documents')
                : 'Unconfirmed'}
            </span>
            <div className="fa-actions">
              <button
                className="btn outline"
                disabled={busy}
                onClick={() => {
                  if (l.attribution?.source !== 'SCHOLAR_KHOJ') {
                    set(l)
                    return
                  }
                  void run(async () => {
                    const page = await request<FormPage>(url + '/' + encodeURIComponent(l.form.id))
                    set(page.listing)
                  })
                }}
              >
                {needsReview(l) ? 'Review notice' : 'Edit listing'}
              </button>
              {l.shopManaged && (
                <button
                  className="textlink"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        'Discard the shop edition? A default listing will reappear if one exists.',
                      )
                    )
                      void run(async () =>
                        saved(
                          await request<Catalogue>(url + '/' + l.form.id, { method: 'DELETE' }),
                        ),
                      )
                  }}
                >
                  Reset listing
                </button>
              )}
            </div>
          </article>
        ))}
        {matches.length > limit && (
          <button type="button" className="btn outline" onClick={() => show(limit + 20)}>
            Show more listings
          </button>
        )}
      </section>
    </div>
  )
}
function Condition({
  fields,
  value,
  change,
}: {
  fields: Question[]
  value: Slot['when']
  change: (v: Slot['when']) => void
}) {
  const options = fields.flatMap((q) => q.choices.map((v) => ({ field: q.key, value: v })))
  return (
    <label>
      Applies when
      <select
        value={value ? JSON.stringify(value) : ''}
        onChange={(e) => change(e.target.value ? JSON.parse(e.target.value) : null)}
      >
        <option value="">Always</option>
        {options.map((o) => (
          <option key={JSON.stringify(o)} value={JSON.stringify(o)}>
            {labels[o.field]} = {o.value}
          </option>
        ))}
      </select>
    </label>
  )
}
function Editor({
  listing,
  close,
  saved,
}: {
  listing: Listing | null
  close: () => void
  saved: (v: Catalogue) => void
}) {
  const reviewing = !!listing && needsReview(listing)
  const automatic = !!listing?.automaticSource || !!listing?.form.id.startsWith('auto-')
  const isArticle = !!listing?.attribution && listing.form.kind === 'VACANCY'
  const [f, set] = useState<Definition>(() => {
      if (!listing) return { ...blank, verifiedOn: day(Date.now()) }
      if (isArticle) return { ...listing.form, source: '', apply: '' }
      return listing.form
    }),
    [published, publish] = useState(listing?.published ?? false),
    { run, busy, issue } = useAction()
  function patch(p: Partial<Definition>) {
    set({ ...f, ...p })
  }
  function field(i: number, p: Partial<Question>) {
    patch({ fields: f.fields.map((q, k) => (k === i ? { ...q, ...p } : q)) })
  }
  function doc(i: number, p: Partial<Slot>) {
    patch({ documents: f.documents.map((q, k) => (k === i ? { ...q, ...p } : q)) })
  }
  function inputs(keys: Detail[]) {
    return keys.map((k) => (
      <label key={k}>
        {details[k]}
        <input
          disabled={k === 'id' && !!listing}
          required={
            (f.kind === 'VACANCY' && !(automatic && noticeOnly(f))) ||
            !['post', 'noticeNumber'].includes(k)
          }
          type={k === 'verifiedOn' ? 'date' : k === 'source' || k === 'apply' ? 'url' : 'text'}
          value={f[k] || ''}
          onChange={(e) => patch({ [k]: e.target.value })}
        />
      </label>
    ))
  }
  return (
    <form
      className="pd-stack listing-editor"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () =>
          saved(
            await request<Catalogue>(url, {
              method: 'PUT',
              body: {
                form:
                  automatic && published && !noticeOnly(f)
                    ? { ...f, verifiedOn: day(Date.now()) }
                    : f,
                version: listing?.version ?? null,
                published,
              },
            }),
          ),
        )
      }}
    >
      <Title text="Catalogue · Listing" />
      <button className="textlink form-back" type="button" onClick={close}>
        ← Catalogue
      </button>
      <h1>{reviewing ? 'Review notice' : listing ? 'Edit listing' : 'New listing'}</h1>
      <div className="listing-sections">
        <section className="pd-card pd-stack">
          <h2>Listing details</h2>
          {listing?.automaticSource && (
            <div className="vacancy-notice fa-compact">
              <strong>
                {listing.automaticSource} · {listing.form.name}
              </strong>
              <span>
                {listing.form.department}
                {listing.form.noticeNumber && ' · ' + listing.form.noticeNumber}
              </span>
              <OfficialLinks
                form={listing.form}
                attribution={listing.attribution}
                publisher={listing.automaticSource}
              />
              {reviewing && (
                <p>
                  Check the official instructions, dates and every document before accepting PDFs.
                  {listing.attribution?.source === 'SCHOLAR_KHOJ' &&
                    ' Check which items apply to fresh and renewal requests.'}
                </p>
              )}
              {listing.paused ? (
                <p>Requests are paused until the publisher confirms this notice.</p>
              ) : listing.attribution ||
                listing.automaticSource === 'MPPSC' ||
                listing.automaticSource === 'UPSC recruitment' ? (
                <small>Confirm the opening and closing dates using the official notice.</small>
              ) : (
                <small>
                  Official dates update automatically. Set an earlier cutoff to close requests
                  sooner at this shop.
                </small>
              )}
            </div>
          )}
          <div className="fa-grid">
            {!automatic && (
              <>
                <label>
                  Type
                  <select
                    value={f.kind}
                    onChange={(e) => patch({ kind: e.target.value as Definition['kind'] })}
                  >
                    <option value="VACANCY">Vacancy</option>
                    <option value="SCHOLARSHIP">Scholarship</option>
                  </select>
                </label>
                <label>
                  Region
                  <select
                    value={f.region}
                    onChange={(e) => patch({ region: e.target.value as Definition['region'] })}
                  >
                    {Object.entries(regions).map(([code, name]) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {isArticle && (
              <>
                <label>
                  Area
                  <select
                    value={f.region}
                    onChange={(e) => patch({ region: e.target.value as Definition['region'] })}
                  >
                    {Object.entries(regions).map(([code, name]) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                {inputs(['source', 'apply'])}
              </>
            )}
            {automatic
              ? f.kind === 'SCHOLARSHIP'
                ? null
                : inputs(listing?.form.noticeNumber ? ['post'] : ['post', 'noticeNumber'])
              : inputs(Object.keys(details) as Detail[])}
            {(['opensAt', 'closesAt'] as const).map((k) => (
              <label key={k}>
                {k === 'opensAt' ? 'Opens' : 'Closes'} (IST)
                <input
                  type="datetime-local"
                  required={
                    !!listing?.attribution ||
                    (f.kind === 'VACANCY' &&
                      (!listing?.automaticSource ||
                        !noticeOnly(f) ||
                        (k === 'closesAt' && !!listing.form.closesAt)))
                  }
                  value={
                    f[k] ? new Date(Date.parse(f[k]) + 19800000).toISOString().slice(0, 16) : ''
                  }
                  onChange={(e) =>
                    patch({
                      [k]: e.target.value
                        ? new Date(e.target.value + '+05:30').toISOString()
                        : null,
                    })
                  }
                />
              </label>
            ))}
            <label>
              Portal fee ₹ (blank if unknown)
              <input
                type="number"
                step=".01"
                min="0"
                value={f.portalFee == null ? '' : f.portalFee / 100}
                onChange={(e) =>
                  patch({ portalFee: e.target.value ? Math.round(+e.target.value * 100) : null })
                }
              />
            </label>
          </div>
          {automatic && (
            <details>
              <summary>Eligibility, instructions &amp; listing details</summary>
              <div className="fa-grid">
                {inputs(['qualification', 'instructions', 'feesNote', 'name', 'department'])}
                {!isArticle && inputs(['apply'])}
              </div>
            </details>
          )}
          <details>
            <summary>Checklist conditions</summary>
            <p>
              Use choices to explain when a document applies. Customers see the conditions directly,
              without entering personal details.
            </p>
            {f.fields.map((q, i) => (
              <div key={i} className="pd-card pd-stack">
                <select value={q.key} onChange={(e) => field(i, { key: e.target.value as Key })}>
                  {Object.entries(labels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Choices separated by |"
                  value={q.choices.join('|')}
                  onChange={(e) =>
                    field(i, { choices: e.target.value ? e.target.value.split('|') : [] })
                  }
                />
                <Condition
                  fields={f.fields.slice(0, i)}
                  value={q.when}
                  change={(when) => field(i, { when })}
                />
                <button
                  className="textlink"
                  type="button"
                  onClick={() => patch({ fields: f.fields.filter((_, k) => k !== i) })}
                >
                  Remove condition field
                </button>
              </div>
            ))}
            <button
              className="btn outline"
              type="button"
              onClick={() =>
                patch({
                  fields: [
                    ...f.fields,
                    { key: 'APPLICATION_TYPE', choices: [], required: false, when: null },
                  ],
                })
              }
            >
              Add condition field
            </button>
          </details>
        </section>
        <section className="pd-card pd-stack listing-documents">
          <h2>Checklist</h2>
          <NoticeReader
            documents={f.documents}
            add={(items) => patch({ documents: [...f.documents, ...items] })}
          />
          {f.documents.map((d, i) => (
            <div key={i} className="pd-card pd-stack">
              {(['slot', 'label', 'hint'] as const)
                .filter((k) => !listing?.automaticSource || k !== 'slot')
                .map((k) => (
                  <label key={k}>
                    {k === 'slot'
                      ? 'Document ID'
                      : k === 'label'
                        ? 'Document name'
                        : 'Instructions (optional)'}
                    <input
                      required={k !== 'hint'}
                      value={d[k] || ''}
                      onChange={(e) => doc(i, { [k]: e.target.value })}
                    />
                  </label>
                ))}
              <label>
                Requirement
                <select
                  value={d.need}
                  onChange={(e) => doc(i, { need: e.target.value as Slot['need'] })}
                >
                  {Object.entries(needs).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <details>
                <summary>Blank form, file limits &amp; conditions</summary>
                <div className="pd-stack">
                  <label>
                    Official blank form link (optional)
                    <input
                      type="url"
                      placeholder="https://"
                      maxLength={800}
                      value={d.templateUrl ?? ''}
                      onChange={(e) => doc(i, { templateUrl: e.target.value || null })}
                    />
                  </label>
                  {d.need !== 'VERIFY' && (
                    <>
                      <label>
                        Max KB
                        <input
                          type="number"
                          min="1"
                          max="20480"
                          value={d.maxKB ?? ''}
                          onChange={(e) => doc(i, { maxKB: +e.target.value || null })}
                        />
                      </label>
                      <div className="fa-actions">
                        {(['JPG', 'PNG', 'PDF'] as Format[]).map((t) => (
                          <label key={t}>
                            <input
                              type="checkbox"
                              checked={d.formats.includes(t)}
                              onChange={(e) =>
                                doc(i, {
                                  formats: e.target.checked
                                    ? [...d.formats, t]
                                    : d.formats.filter((v) => v !== t),
                                })
                              }
                            />{' '}
                            {t}
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                  {(f.fields.length > 0 || d.when) && (
                    <Condition
                      fields={f.fields}
                      value={d.when}
                      change={(when) => doc(i, { when })}
                    />
                  )}
                </div>
              </details>
              <button
                className="textlink"
                type="button"
                onClick={() => patch({ documents: f.documents.filter((_, k) => k !== i) })}
              >
                Remove document
              </button>
            </div>
          ))}
          <button
            className="btn outline"
            type="button"
            disabled={f.documents.length >= 16}
            onClick={() =>
              patch({
                documents: [
                  ...f.documents,
                  {
                    slot: listing?.automaticSource ? 'doc-' + crypto.randomUUID() : '',
                    label: '',
                    need: 'REQUIRED',
                    formats: ['PDF', 'PNG', 'JPG'],
                    maxKB: null,
                    hint: null,
                    when: null,
                  },
                ],
              })
            }
          >
            Add document
          </button>
          <label>
            <input
              type="checkbox"
              checked={automatic ? !f.informationOnly : f.informationOnly}
              onChange={(e) =>
                patch({ informationOnly: automatic ? !e.target.checked : e.target.checked })
              }
            />{' '}
            {automatic ? 'Accept PDF requests' : 'Information only'}
          </label>
          <label>
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => publish(e.target.checked)}
            />{' '}
            Publish at this shop
          </label>
          {published && (
            <label>
              <input required type="checkbox" /> I checked the latest official instructions, dates,
              fees and checklist.
            </label>
          )}
          {issue}
          {f.kind !== 'SERVICE' &&
            !f.informationOnly &&
            !f.documents.some((d) => d.need !== 'VERIFY') && (
              <small>Add at least one document that customers can send to the shop.</small>
            )}
          <button
            className="btn primary"
            disabled={
              busy ||
              (f.kind !== 'SERVICE' &&
                !f.informationOnly &&
                !f.documents.some((d) => d.need !== 'VERIFY'))
            }
          >
            Save listing
          </button>
          <button className="btn outline" type="button" onClick={close}>
            Back without saving
          </button>
        </section>
      </div>
    </form>
  )
}
