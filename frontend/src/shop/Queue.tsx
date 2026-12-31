import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  ArrowUpDown,
  ChevronRight,
  Clock3,
  ExternalLink,
  Files,
  FileText,
  Inbox,
  QrCode,
  Radio,
  ReceiptText,
  RefreshCw,
  Search,
  WifiOff,
  X,
  Zap,
} from 'lucide-react'
import { api } from '../api'
import { RequestError } from '../api/types'
import { useResource } from '../api/useResource'
import { Badge, Busy, Dialog, Problem, Title, statusClass } from '../components/common'
import {
  filters,
  groupOf,
  orderPath,
  plural,
  printable,
  received,
  statuses,
  type ActiveFilter,
  type Summary,
} from '../model'
import { services } from '../pricing/pricing'
import { money } from '../payments/PaymentPanel'
import { useQueueCount, useShop } from './context'
import { QueueSearch } from './QueueSearch'
import { OrderDetails } from './OrderDetails'

const keys = Object.keys(filters) as ActiveFilter[]
const tabLabels = { new: 'New', progress: 'In progress', pickups: 'Ready' }
const wide = window.matchMedia('(min-width: 701px)')
function listen(fn: () => void) {
  wide.addEventListener('change', fn)
  return () => wide.removeEventListener('change', fn)
}
const normalize = (value: string) => value.toLowerCase().replace(/[\s-]/g, '')

function JobRow({ job, active, query }: { job: Summary; active: boolean; query: string }) {
  const { search } = useLocation()
  const action = job.flags?.awaitingApproval
    ? 'Review changes'
    : job.status === 'SUBMITTED'
      ? 'Review & print'
      : printable(job.status)
        ? 'Print files'
        : 'Open'
  const name =
    job.fileNames?.find((file) => query && normalize(file).includes(query)) ?? job.fileNames?.[0]
  const Icon = job.fileCount > 1 ? Files : FileText
  const label = job.flags?.awaitingApproval
    ? 'Approval pending'
    : job.status === 'SUBMITTED'
      ? 'New'
      : job.status === 'READY_FOR_PICKUP'
        ? 'Ready'
        : statuses[job.status]
  return (
    <li>
      <Link
        to={orderPath(job.id) + search}
        state={{ from: '/dashboard' + search }}
        aria-current={active ? 'true' : undefined}
        className="job-row"
      >
        <span className="sr">{action} · </span>
        <span className="job-top">
          <strong className="jobcode">{job.code}</strong>
          <time dateTime={job.createdAt} title={new Date(job.createdAt).toLocaleString('en-IN')}>
            {received(job.createdAt)}
          </time>
          {job.flags?.urgent && (
            <span className="urgent">
              <Zap size={12} fill="currentColor" />
              Urgent
            </span>
          )}
          {job.flags?.total != null && (
            <strong
              className="job-price"
              title={job.status === 'SUBMITTED' ? 'Estimate' : job.flags.method || 'Payment due'}
            >
              {money(job.flags.total)}
            </strong>
          )}
        </span>
        <span className="job-bottom">
          <Icon size={14} />
          <span className="trunc" title={name}>
            {name || plural(job.fileCount, 'file')}
          </span>
          {name && job.fileCount > 1 && <span>+{job.fileCount - 1}</span>}
          <span
            className={
              'job-state ' + (job.flags?.awaitingApproval ? 'waiting' : statusClass(job.status))
            }
          >
            <i />
            {label}
          </span>
        </span>
      </Link>
    </li>
  )
}

function HistoryTable({ rows }: { rows: Summary[] }) {
  const here = useLocation()
  const navigate = useNavigate()
  const state = { from: here.pathname + here.search }
  return (
    <>
      <table className="history-table" aria-label="Order history">
        <thead>
          <tr>
            {['Order', 'Time', 'Files', 'Status', 'Payment', 'Amount', ''].map((label) => (
              <th key={label} scope="col">
                {label || <span className="sr">Details</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((job) => (
            <tr
              key={job.id}
              onClick={(e) => {
                if (!(e.target as Element).closest('a') && !window.getSelection()?.toString())
                  void navigate(orderPath(job.id), { state })
              }}
            >
              <td>
                <Link to={orderPath(job.id)} state={state} className="jobcode">
                  {job.code}
                </Link>
              </td>
              <td>
                <time
                  dateTime={job.createdAt}
                  title={new Date(job.createdAt).toLocaleString('en-IN')}
                >
                  {received(job.createdAt, true)}
                </time>
              </td>
              <td>
                <span className="filecount">
                  <Files size={14} />
                  {plural(job.fileCount, 'file')}
                </span>
              </td>
              <td>
                <Badge status={job.status} />
              </td>
              <td>
                {job.flags?.method === 'CASH'
                  ? 'Cash'
                  : job.flags?.method || (job.flags?.total ? 'Pending' : '—')}
              </td>
              <td>
                <strong>{job.flags?.total == null ? '—' : money(job.flags.total)}</strong>
              </td>
              <td>
                <ChevronRight size={16} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <footer className="desk-foot">
        {plural(rows.length, 'order')}
        <span className="row">
          <Clock3 size={15} />
          Local time
        </span>
      </footer>
    </>
  )
}

export function Queue({ history = false }: { history?: boolean }) {
  const { id } = useParams()
  const here = useLocation()
  const desktop = useSyncExternalStore(listen, () => wide.matches)
  if (id && (!desktop || here.state?.from?.startsWith?.('/dashboard/history'))) {
    return <OrderDetails key={id} id={id} />
  }
  return <QueueList history={history} id={id} desktop={desktop} />
}

function QueueList({ history, id, desktop }: { history: boolean; id?: string; desktop: boolean }) {
  const { shop, link, showPoster, storage, fileQuery, setFileQuery } = useShop()
  const {
    value: jobs,
    error,
    reload,
    pending,
  } = useResource((history ? 'history/' : 'orders/') + shop.slug, () => api.jobs(history), true)
  useQueueCount('prints', history ? undefined : jobs?.length)
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const [filtersOpen, showFilters] = useState(false)
  const query = search.get('q') || (history ? '' : fileQuery)
  const key = useLocation().key + ':' + query
  const [pinned, pin] = useState<{ key: string; id: string }>()
  function change(next: URLSearchParams) {
    void navigate(
      { pathname: history ? '/dashboard/history' : '/dashboard', search: next.toString() },
      { replace: true, flushSync: true, preventScrollReset: true },
    )
  }
  function parameter(name: string, value: string) {
    const next = new URLSearchParams(search)
    if (value) next.set(name, value)
    else next.delete(name)
    change(next)
  }
  function findOrder(value: string) {
    // Only a complete order code can go into a shareable active queue URL.
    const code = normalize(value)
    const local = !history && !jobs?.some((job) => normalize(job.code) === code)
    setFileQuery(local ? value : '')
    if (!local || id || search.has('q')) parameter('q', local ? '' : value)
  }
  const requested = search.get('filter') as ActiveFilter
  const group = history ? 'history' : keys.includes(requested) ? requested : 'all'
  const headline = history ? 'Order history' : 'Print orders'
  const q = normalize(query)
  const subset = (jobs ?? []).filter((j) =>
    group === 'all' ? groupOf(j.status) !== 'history' : groupOf(j.status) === group,
  )
  const service = search.get('service') || '',
    sort = search.get('sort') || ''
  const closed = search.get('closed') || ''
  function applyFilters(filters?: FormData) {
    const next = new URLSearchParams(search)
    for (const key of ['service', 'sort']) {
      const value = filters?.get(key)
      if (value) next.set(key, String(value))
      else next.delete(key)
    }
    change(next)
    showFilters(false)
  }
  const rows = subset.filter(
    (j) =>
      (normalize(j.code).includes(q) ||
        (!history && j.fileNames?.some((n) => normalize(n).includes(q)))) &&
      (!service ||
        (service === 'urgent' ? j.flags?.urgent : j.flags?.services?.includes(service))) &&
      (!history || !closed || (closed === 'collected') === (j.status === 'COLLECTED')),
  )
  if (sort === 'old') rows.reverse()
  if (sort === 'urgent') rows.sort((a, b) => Number(!!b.flags?.urgent) - Number(!!a.flags?.urgent))
  if (sort === 'due')
    rows.sort((a, b) => (a.flags?.readyAt || 'z').localeCompare(b.flags?.readyAt || 'z'))
  // Keep the current order under the operator's cursor when a new order arrives.
  const selected =
    history || !desktop ? undefined : id || (pinned?.key === key ? pinned.id : rows[0]?.id)
  useEffect(() => {
    if (!id && selected) pin({ key, id: selected })
  }, [id, key, selected])
  if (error instanceof RequestError && [401, 403].includes(error.status))
    return (
      <Problem title="Sign in again" error={error}>
        <a href="/sign-in" className="btn primary">
          Sign in
        </a>
      </Problem>
    )
  if (!jobs && !id)
    return error ? (
      <Problem title="Couldn’t load orders" error={error} retry={reload} />
    ) : (
      <Busy>Loading orders…</Busy>
    )
  const count = (key: ActiveFilter) => jobs?.filter((j) => groupOf(j.status) === key).length ?? 0
  const paused = !shop.open || storage.value?.uploadsPaused
  const lookup = (
    <div className="lookup">
      <QueueSearch value={query} onChange={findOrder} history={history} />
      <button
        className={'iconbtn outline square queue-filter' + (service || sort ? ' applied' : '')}
        title="Filter and sort orders"
        aria-label="Filter and sort orders"
        aria-haspopup="dialog"
        onClick={() => showFilters(true)}
      >
        <ArrowUpDown size={18} />
      </button>
    </div>
  )
  const empty = (
    <div className="noorders" role="status">
      <span className="well">{q ? <Search size={24} /> : <Inbox size={24} />}</span>
      <h2>
        {q || service || closed
          ? 'No matching orders'
          : history
            ? 'No past orders'
            : 'No orders here yet'}
      </h2>
      <p>
        {service || closed
          ? 'Try another filter.'
          : q
            ? 'Check the spelling or clear your search.'
            : history
              ? 'Closed orders will appear here.'
              : group === 'all'
                ? 'Print requests appear here once the customer finishes uploading.'
                : 'Try another filter to see your other active orders.'}
      </p>
      {q ? (
        <button className="btn outline small" onClick={() => findOrder('')}>
          Clear search
        </button>
      ) : service || closed || (!history && group !== 'all') ? (
        <button className="btn outline small" onClick={() => change(new URLSearchParams())}>
          Reset filters
        </button>
      ) : (
        !history &&
        (link.publicUrl ? (
          <button className="btn outline small" onClick={showPoster}>
            <QrCode size={16} />
            View shop QR
          </button>
        ) : (
          <Link className="btn outline small" to={link.href} target="_blank" rel="noreferrer">
            <ExternalLink size={16} />
            Open local shop
          </Link>
        ))
      )}
    </div>
  )
  const refresh = (
    <button
      type="button"
      className="iconbtn outline square refresh-orders"
      title="Refresh orders"
      aria-label="Refresh orders"
      disabled={pending}
      onClick={reload}
    >
      <RefreshCw size={15} className={pending ? 'spin' : ''} />
    </button>
  )
  const displayFilters = (service || sort) && (
    <div className="queue-filter-summary">
      <span>
        {[
          service === 'urgent' ? 'Urgent only' : services[service as keyof typeof services],
          sort === 'old'
            ? 'Oldest first'
            : sort === 'urgent'
              ? 'Urgent first'
              : sort === 'due'
                ? 'Ready time'
                : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      <button className="textlink" onClick={() => applyFilters()}>
        <X size={14} />
        Reset
      </button>
    </div>
  )
  return (
    <div className={history ? 'queue-history' : 'queue-active'}>
      {!selected && <Title text={headline} />}
      <div className="desk-title">
        <div>
          <h1>
            {headline}
            {!history && <span className="qty">{jobs?.length ?? '…'}</span>}
          </h1>
          {history && <p>Closed print orders and payment records.</p>}
        </div>
        {history ? (
          <Link className="btn outline" to="/dashboard/today">
            <ReceiptText size={17} />
            Today’s summary
          </Link>
        ) : (
          <div className="queue-sync">
            <span className={'live' + (error || paused ? ' dim' : '')}>
              <Radio size={16} />
              {error ? 'Offline' : paused ? 'Paused' : 'Live'}
            </span>
            <small>Updates every 10s</small>
            {refresh}
          </div>
        )}
      </div>
      {!!error && (
        <div className="notice bad retry" role="alert">
          <WifiOff size={18} />
          <span className="grow">Connection lost. These orders may be out of date.</span>
          <button className="textlink" onClick={reload}>
            Reconnect
          </button>
        </div>
      )}
      {!shop.open && !storage.value?.uploadsPaused && !history && (
        <p className="workspace-note">
          New orders are paused. You can still process orders in your queue.
        </p>
      )}
      {history ? (
        <section className="desk-table">
          <div className="desk-toolbar">
            {lookup}
            <div className="seg">
              {[
                ['', 'All'],
                ['collected', 'Collected'],
                ['other', 'Other'],
              ].map(([v, label]) => (
                <button
                  key={v}
                  className={closed === v ? 'chosen' : ''}
                  aria-pressed={closed === v}
                  onClick={() => parameter('closed', v)}
                >
                  {label}
                </button>
              ))}
            </div>
            {refresh}
          </div>
          {displayFilters}
          {rows.length ? <HistoryTable rows={rows} /> : empty}
        </section>
      ) : (
        <div className={'counter-split' + (!selected ? ' unselected' : '')}>
          <section className="queue-list" aria-label="Order list">
            {lookup}
            <div className="queue-tabs">
              <button aria-pressed={group === 'all'} onClick={() => parameter('filter', '')}>
                All <b>{jobs?.length ?? 0}</b>
              </button>
              <div className="panels">
                {keys.map((key) => (
                  <button
                    key={key}
                    aria-pressed={group === key}
                    aria-description={filters[key]}
                    onClick={() => parameter('filter', group === key ? '' : key)}
                  >
                    {tabLabels[key]} <b>{count(key)}</b>
                  </button>
                ))}
              </div>
            </div>
            {displayFilters}
            {rows.length ? (
              <ul className="job-list">
                {rows.map((job) => (
                  <JobRow key={job.id} job={job} query={q} active={job.id === selected} />
                ))}
              </ul>
            ) : jobs ? (
              empty
            ) : (
              <Busy>Loading queue…</Busy>
            )}
            {!desktop && (
              <Link
                className="view-shop"
                aria-label="View shop page"
                to={link.href}
                target="_blank"
                rel="noreferrer"
              >
                View shop <ExternalLink size={14} />
              </Link>
            )}
          </section>
          {selected && <OrderDetails key={selected} id={selected} embedded />}
        </div>
      )}
      {filtersOpen && (
        <Dialog title="Filter and sort orders" close={() => showFilters(false)}>
          <form
            className="pd-stack queue-options"
            onSubmit={(event) => {
              event.preventDefault()
              applyFilters(new FormData(event.currentTarget))
            }}
          >
            <label>
              Requested service
              <select aria-label="Requested service" name="service" defaultValue={service}>
                <option value="">All services</option>
                <option value="urgent">Urgent only</option>
                {Object.entries(services).map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Sort orders
              <select name="sort" defaultValue={sort}>
                <option value="">Newest first</option>
                <option value="old">Oldest first</option>
                <option value="urgent">Urgent first</option>
                <option value="due">Ready time</option>
              </select>
            </label>
            <div className="between">
              <button type="button" className="textlink" onClick={() => applyFilters()}>
                Reset
              </button>
              <button type="submit" className="btn primary">
                Apply filters
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
