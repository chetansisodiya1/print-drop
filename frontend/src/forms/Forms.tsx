import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import {
  BriefcaseBusiness,
  CalendarClock,
  ChevronRight,
  CircleHelp,
  ExternalLink,
  GraduationCap,
  Info,
  MapPin,
  SearchX,
  SlidersHorizontal,
} from 'lucide-react'
import { api } from '../api'
import { message, RequestError } from '../api/types'
import { useResource } from '../api/useResource'
import folder from '../assets/folder.webp'
import { Alert, Busy, Dialog, Title } from '../components/common'
import { shopPath, type PublicShop } from '../model'
import { QueueSearch } from '../shop/QueueSearch'
import { Checklist } from './Checklist'
import {
  calendar,
  day,
  publicPath,
  regions,
  type Card,
  type Directory,
  type FormPage,
} from './model'
import {
  availability,
  defaults,
  indexCard,
  kinds,
  levels,
  results,
  type Filters,
  type Kind,
} from './search'
import { CustomerShell, FormsBar, useNow } from './shared'
import { cataloguePoll, useCatalogueLoader } from './useCatalogueLoader'

const batchSize = 20

export function FormsPage() {
  const { slug = '' } = useParams()
  return <CataloguePage key={slug} slug={slug} />
}

function CataloguePage({ slug }: { slug: string }) {
  const base = publicPath(slug) + '/forms'
  const [params] = useSearchParams()
  const selected = params.get('form')
  // A shared checklist link needs the shop and one listing. Fetch the index only on
  // entering search or if a missing automatic listing could still be warming up.
  const [browsing, browse] = useState(!selected)
  const showDirectory = useCallback(() => browse(true), [])
  useEffect(() => {
    if (!selected) showDirectory()
  }, [selected, showDirectory])
  const profile = useResource('form-shop/' + slug, () => api.publicShop(slug), cataloguePoll)
  const load = useCatalogueLoader<Directory>(base + '/search')
  const data = useResource(
    browsing ? base + '/search' : 'deferred',
    () => (browsing ? load() : Promise.resolve(null)),
    browsing && cataloguePoll,
  )
  const directory = data.value
  const [search, find] = useState('')
  const [kind, category] = useState<Kind>('ALL')
  const [filters, filter] = useState(defaults)
  const [filtering, openFilters] = useState(false)
  const [about, showAbout] = useState(false)
  const [limit, show] = useState(batchSize)
  const query = useDeferredValue(search)
  const now = useNow()
  const entries = directory?.entries
  const refreshMissing = useCallback(
    (id: string) => {
      if (entries?.some((card) => card.id === id)) void data.reload()
    },
    [entries, data.reload],
  )
  const index = useMemo(() => entries?.map(indexCard) ?? [], [entries])
  const list = useMemo(
    () => results(index, query, kind, filters, now),
    [index, query, kind, filters, now],
  )
  const position = useRef<{ id: string; y: number } | null>(null)
  const remember = useCallback((id: string) => {
    position.current = { id, y: window.scrollY }
  }, [])
  const activeFilters = Object.values(filters).filter(Boolean).length
  useEffect(() => {
    if (data.pending || data.error || !directory?.refreshing) return
    const timer = window.setTimeout(() => {
      if (!document.hidden) void data.reload()
    }, 5_000)
    return () => window.clearTimeout(timer)
  }, [data.pending, data.error, directory, data.reload])
  useLayoutEffect(() => {
    if (selected) window.scrollTo(0, 0)
    else if (position.current) {
      const { y, id } = position.current
      position.current = null
      document.getElementById('result-' + id)?.focus({ preventScroll: true })
      window.scrollTo(0, y)
    }
  }, [selected])

  if (!profile.value) {
    return profile.error ? (
      <Alert retry={profile.reload}>{message(profile.error)}</Alert>
    ) : (
      <Busy>Loading forms…</Busy>
    )
  }
  const shop = profile.value
  const reset = () => {
    show(batchSize)
    find('')
    category('ALL')
    filter(defaults)
  }
  return (
    <CustomerShell shop={shop}>
      {!!profile.error && <Alert retry={profile.reload}>Refresh to check shop availability.</Alert>}
      {!selected && !!data.error && (
        <Alert retry={data.reload}>Refresh to check the latest forms.</Alert>
      )}
      {selected && !/^[a-z][a-z0-9-]{1,69}$/.test(selected) ? (
        <div className="fa-stack">
          <FormsBar />
          <Alert>This listing is unavailable. Check the link or search again.</Alert>
        </div>
      ) : selected ? (
        <Details
          key={selected}
          shop={shop}
          base={base}
          id={selected}
          stale={!!profile.error}
          refreshing={directory?.refreshing ?? (browsing && data.pending)}
          checkDirectory={browsing ? undefined : showDirectory}
          refreshMissing={refreshMissing}
          now={now}
        />
      ) : !directory ? (
        !data.error && <Busy>Loading forms…</Busy>
      ) : (
        <section className="form-directory">
          <Title text="Online Form Filling" />
          <FormsBar
            title="Online form filling"
            to={shopPath(shop.slug)}
            back={'Back to ' + shop.name}
          >
            <button
              className="iconbtn"
              aria-label="About listings"
              title="About listings"
              aria-haspopup="dialog"
              onClick={() => showAbout(true)}
            >
              <CircleHelp size={20} />
            </button>
          </FormsBar>
          <div className="form-finder-heading">
            <div className="fa-compact">
              <h1>Find a form</h1>
              <p>Check what you need to apply.</p>
            </div>
            <img src={folder} width={85} height={85} alt="" />
          </div>
          <div className="directory-controls">
            <div className="form-search-row">
              <QueueSearch
                forms
                value={search}
                onChange={(value) => {
                  find(value)
                  show(batchSize)
                }}
              />
              <button
                type="button"
                className={
                  'iconbtn square outline queue-filter' + (activeFilters ? ' applied' : '')
                }
                aria-label="Filter forms"
                title="Filter forms"
                aria-haspopup="dialog"
                onClick={() => openFilters(true)}
              >
                <SlidersHorizontal size={18} />
              </button>
            </div>
            <div className="form-categories seg" role="group" aria-label="Form type">
              {(Object.keys(kinds) as Kind[]).map((k) => (
                <button
                  type="button"
                  key={k}
                  className={kind === k ? 'chosen' : undefined}
                  aria-pressed={kind === k}
                  onClick={() => {
                    category(k)
                    show(batchSize)
                  }}
                >
                  {kinds[k]}
                </button>
              ))}
            </div>
          </div>
          <div className="result-count">
            <small role="status" className="forms-caption">
              {list.length.toLocaleString('en-IN')} {list.length === 1 ? 'result' : 'results'}
            </small>
            <button
              type="button"
              className="textlink"
              aria-pressed={filters.window === 'SOON'}
              title={availabilityOptions.SOON}
              onClick={() => {
                filter({ ...filters, window: filters.window === 'SOON' ? '' : 'SOON' })
                show(batchSize)
              }}
            >
              <CalendarClock size={15} /> Closing soon
            </button>
          </div>
          {(directory.refreshing || directory.partial) && (
            <small role="status">
              {directory.refreshing ? 'Checking for updates…' : 'Some sources unavailable'}
            </small>
          )}
          {activeFilters > 0 && (
            <div className="between filter-summary">
              <small className="active-criteria">
                {[
                  regions[filters.region as keyof typeof regions],
                  levels[filters.level as keyof typeof levels],
                  availabilityOptions[filters.window as keyof typeof availabilityOptions],
                  filters.by && 'By ' + calendar(filters.by),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              <button
                className="textlink"
                onClick={() => {
                  filter(defaults)
                  show(batchSize)
                }}
              >
                Clear filters
              </button>
            </div>
          )}
          {!list.length ? (
            <div className="form-empty">
              <SearchX size={23} />
              <p>
                {directory.refreshing
                  ? 'Looking for new listings…'
                  : 'No matches. Try another name or a wider filter.'}
              </p>
              <button className="textlink" onClick={reset}>
                Show all forms
              </button>
            </div>
          ) : (
            <ul
              className="form-results"
              aria-label="Forms and vacancies"
              aria-busy={query !== search}
            >
              {list.slice(0, limit).map((card) => (
                <Result card={card} key={card.id} remember={remember} now={now} />
              ))}
            </ul>
          )}
          {list.length > limit && (
            <button className="btn outline" onClick={() => show(limit + batchSize)}>
              Show more results
            </button>
          )}
          <div className="form-guidance">
            <Info size={15} />
            Confirm dates in the official notice.
          </div>
          {about && (
            <Dialog title="About listings" close={() => showAbout(false)}>
              <div className="pd-stack">
                <p>
                  Search government vacancies and scholarships by post, department or area. Use
                  filters to narrow the results by qualification or deadline.
                </p>
                <p>
                  Open a listing to see its source. Confirm dates and eligibility with the
                  department before applying.
                </p>
                <p>
                  Use a checklist to pack documents for a visit. When the shop accepts requests, you
                  can also prepare and review one PDF before sharing it.
                </p>
              </div>
            </Dialog>
          )}
          {filtering && (
            <FilterDialog
              filters={filters}
              close={() => openFilters(false)}
              apply={(next) => {
                filter(next)
                show(batchSize)
                openFilters(false)
              }}
            />
          )}
        </section>
      )}
    </CustomerShell>
  )
}

function timing(card: Card) {
  const due = card.closesAt && calendar(card.closesAt)
  if (card.window === 'CLOSED') return 'Closed' + (due ? ' · ' + due : '')
  if (card.paused) return 'Requests paused'
  if (card.window === 'UPCOMING')
    return card.opensAt ? 'Opens ' + calendar(card.opensAt) : 'Upcoming'
  if (card.window === 'OPEN') return due ? 'Apply by ' + due : 'Checklist available'
  if (card.citation) return due ? 'Reported deadline · ' + due : 'Confirm dates on the source site'
  const label = card.paper ? 'Paper form' : card.checklist ? 'Guidance' : 'Notice only'
  return label + (due ? ' · Due ' + due : ' · Check dates')
}

const month = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', month: 'short' })

const Result = memo(function Result({
  card,
  remember,
  now,
}: {
  card: Card
  remember: (id: string) => void
  now: number
}) {
  const job = card.kind === 'VACANCY'
  const date = card.window === 'UPCOMING' ? card.opensAt : card.closesAt
  const closing =
    !card.paused &&
    card.window !== 'UPCOMING' &&
    card.closesAt &&
    Date.parse(card.closesAt) > now &&
    Date.parse(card.closesAt) <= now + 7 * 86_400_000
  const qualification = card.levels
    .map((level) => levels[level as keyof typeof levels] ?? level)
    .join(', ')
  const posts = card.posts
  const includesCount =
    posts &&
    new RegExp(String.raw`\b${posts}\s*(?:posts?|vacanc(?:y|ies)|seats?|पद)`, 'i').test(
      card.name.replaceAll(',', ''),
    )
  return (
    <li>
      <Link
        className="opportunity-link"
        id={'result-' + card.id}
        to={'?form=' + encodeURIComponent(card.id)}
        onClick={() => remember(card.id)}
      >
        {date && !card.paused ? (
          <time
            className={'form-date-tile' + (closing ? ' ending' : '')}
            dateTime={date}
            aria-hidden="true"
          >
            <b>{day(date).slice(-2)}</b>
            <small>{month.format(new Date(date))}</small>
          </time>
        ) : (
          <span className="form-date-tile">
            {job ? <BriefcaseBusiness size={20} /> : <GraduationCap size={21} />}
          </span>
        )}
        <div className="form-list-title">
          <h3>{card.post || card.name}</h3>
          {card.post && <span>{card.name}</span>}
          <small>
            {card.department}
            {posts &&
              !includesCount &&
              ' · ' + posts.toLocaleString('en-IN') + (posts === 1 ? ' post' : ' posts')}
          </small>
          <small className={'form-date window-' + card.window}>{timing(card)}</small>
        </div>
        <ChevronRight size={18} aria-hidden="true" />
        <div className="form-meta">
          <span>
            <MapPin size={15} />
            {card.areas.map((a) => regions[a]).join(', ') || regions[card.region]}
          </span>
          <span>
            {qualification || !job ? <GraduationCap size={15} /> : <BriefcaseBusiness size={15} />}
            {qualification || (job ? 'Vacancy' : 'Scholarship')}
          </span>
        </div>
      </Link>
      {card.citation && (
        <small className="form-credit">
          {job ? 'Source' : 'Verify before applying'}
          <a href={card.citation} target="_blank" rel="noopener noreferrer">
            {job ? card.publisher : 'Official website'} <ExternalLink size={12} />
          </a>
        </small>
      )}
    </li>
  )
})

function Details({
  shop,
  base,
  id,
  stale,
  refreshing,
  checkDirectory,
  refreshMissing,
  now,
}: {
  shop: PublicShop
  base: string
  id: string
  stale: boolean
  refreshing: boolean
  checkDirectory?: () => void
  refreshMissing: (id: string) => void
  now: number
}) {
  const path = base + '/listing/' + encodeURIComponent(id)
  const load = useCatalogueLoader<FormPage>(path)
  const data = useResource(path, load, cataloguePoll)
  const missing = data.error instanceof RequestError && [404, 410].includes(data.error.status)
  const checkStartup = missing && id.startsWith('auto-') && !!checkDirectory && !data.value
  const wasRefreshing = useRef(refreshing)
  const wasMissing = useRef(false)
  useEffect(() => {
    // A publisher or shop may have withdrawn a result since the last index refresh.
    if (missing && !wasMissing.current) refreshMissing(id)
    wasMissing.current = missing
  }, [id, missing, refreshMissing])
  useEffect(() => {
    if (checkStartup) {
      checkDirectory()
      return
    }
    const justFinished = wasRefreshing.current && !refreshing
    wasRefreshing.current = refreshing
    if (justFinished && data.error && !data.pending) {
      void data.reload()
      return
    }
    if (!data.error || !refreshing || data.pending) return
    const timer = window.setTimeout(() => {
      if (!document.hidden) void data.reload()
    }, 5_000)
    return () => window.clearTimeout(timer)
  }, [checkStartup, checkDirectory, refreshing, data.error, data.pending, data.reload])
  if (!data.value)
    return (
      <>
        <FormsBar />
        {data.error && !data.pending && !refreshing && !checkStartup ? (
          <Alert retry={data.reload}>
            {missing
              ? 'This listing is unavailable. Check the latest results in All forms.'
              : message(data.error)}
          </Alert>
        ) : (
          <Busy>Checking requirements…</Busy>
        )}
      </>
    )
  const listing = availability(data.value.listing, now)
  return (
    <>
      <Title text={listing.form.name} />
      {!!data.error && (
        <Alert retry={data.reload}>
          {missing
            ? 'This listing is no longer available. Sending is off. Save any PDF you have prepared before leaving.'
            : 'Check the latest requirements before sending files.'}
        </Alert>
      )}
      <Checklist
        listing={listing}
        catalogue={data.value}
        shop={shop}
        stale={stale || !!data.error}
        unavailable={missing}
      />
    </>
  )
}

const availabilityOptions = {
  OPEN: 'Open for documents',
  SOON: 'Closing in the next 7 days',
  UPCOMING: 'Upcoming',
  INFORMATION: 'Information only',
  CLOSED: 'Closed',
}

function FilterDialog({
  filters,
  close,
  apply,
}: {
  filters: Filters
  close: () => void
  apply: (next: Filters) => void
}) {
  return (
    <Dialog title="Filter forms" close={close}>
      <form
        className="pd-stack queue-options"
        onSubmit={(event) => {
          event.preventDefault()
          const fields = new FormData(event.currentTarget)
          apply({
            region: String(fields.get('region')),
            level: String(fields.get('level')),
            window: String(fields.get('window')),
            by: String(fields.get('by')),
          })
        }}
      >
        <label>
          Area
          <select name="region" defaultValue={filters.region}>
            <option value="">All states and central</option>
            {Object.entries(regions)
              .filter(([key]) => key !== 'OTHER')
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {key === 'CENTRAL' ? 'Central / All India' : label}
                </option>
              ))}
          </select>
        </label>
        <label>
          Qualification or study level
          <select name="level" defaultValue={filters.level}>
            <option value="">All levels</option>
            {Object.entries(levels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Availability
          <select name="window" defaultValue={filters.window}>
            <option value="">All current</option>
            {Object.entries(availabilityOptions).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Deadline on or before
          <input type="date" name="by" defaultValue={filters.by} />
        </label>
        <div className="fa-actions">
          <button className="btn primary">Apply filters</button>
          <button type="button" className="btn outline" onClick={() => apply(defaults)}>
            Reset
          </button>
        </div>
      </form>
    </Dialog>
  )
}
