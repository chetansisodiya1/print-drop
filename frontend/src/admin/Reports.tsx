import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  ArrowRight,
  Banknote,
  Calendar,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  CirclePause,
  ClipboardList,
  DoorOpen,
  ListChecks,
  Printer,
  ScanLine,
  ShieldCheck,
  Store,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { Select } from '../components/common'
import { type Activity, type Breakdown, type Day, type Overview, useAdminData } from './api'
import {
  Badge,
  Data,
  Heading,
  IconTile,
  ShopScope,
  money,
  number,
  shortDay,
  words,
  type Tone,
} from './shared'

function Stat({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string
  value: string
  hint: string
  icon: LucideIcon
  tone?: Tone
}) {
  return (
    <div className="ad-card ad-stat">
      <span>{label}</span>
      <IconTile icon={icon} tone={tone} />
      <strong>{value}</strong>
      <small>{hint}</small>
    </div>
  )
}

function Totals({ days, today = false }: { days: Day[]; today?: boolean }) {
  const cash = days.reduce((sum, d) => sum + d.cash, 0)
  const upi = days.reduce((sum, d) => sum + d.upi, 0)
  const prints = days.reduce((sum, d) => sum + d.prints, 0)
  const forms = days.reduce((sum, d) => sum + d.applications, 0)
  const period = days.length === 1 ? 'Today' : 'Last ' + days.length + ' days'
  return (
    <div className={today ? 'ad-totals ad-today' : 'ad-totals'}>
      <Stat label="Print orders" icon={Printer} value={number(prints)} hint={period} />
      <Stat label="Form requests" icon={ClipboardList} value={number(forms)} hint={period} />
      {today ? (
        <>
          <Stat
            label="UPI received"
            icon={ScanLine}
            tone="blue"
            value={money(upi)}
            hint="Confirmed today"
          />
          <Stat
            label="Cash received"
            icon={Banknote}
            tone="good"
            value={money(cash)}
            hint="Confirmed today"
          />
        </>
      ) : (
        <Stat
          label="Total received"
          icon={Wallet}
          tone="good"
          value={money(upi + cash)}
          hint={'UPI ' + money(upi) + ' · Cash ' + money(cash)}
        />
      )}
    </div>
  )
}

// Use four evenly spaced, whole-number intervals, including when all days are empty.
function tickSize(peak: number) {
  const interval = Math.max(1, peak / 4)
  const magnitude = 10 ** Math.floor(Math.log10(interval))
  const scale = interval / magnitude
  return magnitude * (scale <= 1 ? 1 : scale <= 2 ? 2 : scale <= 5 ? 5 : 10)
}

function Chart({ days }: { days: Day[] }) {
  const [selected, setSelected] = useState('')
  const focus = days.find((d) => d.date === selected) ?? days.at(-1)
  if (!focus) return null
  const tick = tickSize(Math.max(...days.map((d) => d.prints + d.applications)))
  const max = tick * 4
  const dense = days.length > 7
  const index = days.indexOf(focus)
  return (
    <section className="ad-card ad-chart">
      <div className="ad-between">
        <h2>Daily requests</h2>
        <Badge>
          <Calendar size={14} />
          Last {days.length} days
        </Badge>
      </div>
      <div className="ad-legend">
        <span>Print orders</span>
        <span>Form requests</span>
      </div>
      <div className="ad-graph" style={{ paddingLeft: Math.max(34, number(max).length * 7 + 12) }}>
        <div
          className={'ad-plot' + (dense ? ' ad-dense' : '')}
          role="group"
          aria-label="Daily print orders and form requests"
        >
          <div className="ad-guides" aria-hidden="true">
            {[4, 3, 2, 1, 0].map((n) => (
              <div key={n}>
                <span>{number(n * tick)}</span>
              </div>
            ))}
          </div>
          {days.map((day, i) => {
            const total = day.prints + day.applications
            return (
              <button
                key={day.date}
                type="button"
                aria-pressed={day.date === focus.date}
                aria-label={
                  shortDay(day.date) +
                  ', ' +
                  number(day.prints) +
                  ' prints, ' +
                  number(day.applications) +
                  ' forms, ' +
                  money(day.cash + day.upi) +
                  ' received'
                }
                onClick={() => setSelected(day.date)}
                onFocus={() => setSelected(day.date)}
                onMouseEnter={() => setSelected(day.date)}
              >
                <span className="ad-column" style={{ height: (total / max) * 100 + '%' }}>
                  {day.applications > 0 && (
                    <i style={{ height: (day.applications / total) * 100 + '%' }} />
                  )}
                </span>
                <small>
                  {dense ? (i % 5 === 0 ? Number(day.date.slice(-2)) : '') : shortDay(day.date)}
                </small>
              </button>
            )
          })}
        </div>
      </div>
      <div className="ad-chart-selection">
        {dense && (
          <button
            className="iconbtn"
            aria-label="Previous day"
            disabled={!index}
            onClick={() => setSelected(days[index - 1].date)}
          >
            <ChevronLeft size={17} />
          </button>
        )}
        <span aria-live="polite" aria-atomic="true">
          {shortDay(focus.date)} · {number(focus.prints)} prints · {number(focus.applications)}{' '}
          forms · {money(focus.cash + focus.upi)} received
        </span>
        {dense && (
          <button
            className="iconbtn"
            aria-label="Next day"
            disabled={index === days.length - 1}
            onClick={() => setSelected(days[index + 1].date)}
          >
            <ChevronRight size={17} />
          </button>
        )}
      </div>
    </section>
  )
}

function Directory({ summary: s }: { summary: Overview }) {
  const rows: [string, string, number, LucideIcon, Tone][] = [
    ['Registered shops', 'shops', s.shops, Store, 'warm'],
    ['Accepting orders', 'shops?filter=open', s.open, DoorOpen, 'good'],
    ['Suspended', 'shops?filter=suspended', s.suspended, CirclePause, 'warm'],
    ['Shop members', 'members', s.members, UsersRound, 'blue'],
    ['Admins', 'admins', s.admins, ShieldCheck, 'warm'],
  ]
  return (
    <section className="ad-card ad-directory">
      <div className="ad-between">
        <h2>Platform</h2>
        <Badge tone="good" dot>
          Live
        </Badge>
      </div>
      <div>
        {rows.map(([label, path, count, icon, tone]) => (
          <Link key={path} className="ad-area" to={'/admin/' + path}>
            <IconTile icon={icon} size="small" tone={tone} />
            <span>{label}</span>
            <strong>{number(count)}</strong>
            <ChevronRight size={16} />
          </Link>
        ))}
      </div>
      <Link className="ad-link" to="/admin/events">
        <ListChecks size={16} />
        View activity log
      </Link>
    </section>
  )
}

export function OverviewPage() {
  const data = useAdminData<Overview>('overview', 60000)
  const date =
    data.value &&
    new Date(data.value.today.date).toLocaleDateString('en-IN', {
      dateStyle: 'full',
      timeZone: 'Asia/Kolkata',
    })
  return (
    <div className="ad-flow">
      <Heading title="Overview" description={date && date + ' · India time'}>
        <Link className="btn outline" to="/admin/activity">
          <ChartNoAxesCombined size={17} />
          View reports
        </Link>
      </Heading>
      <Data data={data}>
        {(s) => (
          <>
            {(s.settings.maintenance || !s.settings.registrationEnabled) && (
              <Link to="/admin/settings" className="ad-warning">
                {s.settings.maintenance
                  ? 'Maintenance is on. New uploads and registrations are paused.'
                  : 'New shop registration is paused.'}
                <ArrowRight size={16} />
              </Link>
            )}
            <Totals days={[s.today]} today />
            <div className="ad-overview">
              <Chart days={s.days} />
              <Directory summary={s} />
            </div>
            {s.shops === 0 && (
              <p>No shops have registered yet. New shops will appear here automatically.</p>
            )}
          </>
        )}
      </Data>
    </div>
  )
}

function Statuses({ title, rows }: { title: string; rows: Breakdown[] }) {
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  return (
    <section className="ad-card ad-breakdown">
      <h2>{title}</h2>
      {rows.length ? (
        rows.map((r) => (
          <div className="ad-stat-line" key={r.status}>
            <div className="ad-between">
              <span>{words(r.status)}</span>
              <strong>{number(r.count)}</strong>
            </div>
            <progress max={total || 1} value={r.count} aria-label={words(r.status)} />
          </div>
        ))
      ) : (
        <p>No requests in this period.</p>
      )}
    </section>
  )
}

export function ActivityPage() {
  const [params] = useSearchParams()
  const shop = params.get('shop')
  const [period, setPeriod] = useState('7')
  const data = useAdminData<Activity>(
    'activity?days=' + period + (shop ? '&shop=' + encodeURIComponent(shop) : ''),
  )
  const dates = data.value?.days
  const range = dates?.length
    ? shortDay(dates[0].date) +
      (dates.length > 1 ? ' – ' + shortDay(dates[dates.length - 1].date) : '') +
      ' · '
    : ''
  return (
    <div className="ad-flow">
      <ShopScope shop={shop}>View all shops’ reports</ShopScope>
      <Heading
        title="Orders & payments"
        description={
          (shop ? (data.value?.shopName ?? 'Shop report') : 'All shops') +
          ' · ' +
          range +
          'India time'
        }
      >
        <Select
          label="Report period"
          value={period}
          change={setPeriod}
          options={[
            ['1', 'Today'],
            ['7', 'Last 7 days'],
            ['30', 'Last 30 days'],
          ]}
        />
      </Heading>
      <Data data={data}>
        {(a) => (
          <>
            <Totals days={a.days} />
            <div className={a.days.length > 1 ? 'ad-overview' : 'ad-pair'}>
              {a.days.length > 1 && <Chart key={period} days={a.days} />}
              <Statuses title="Print order status" rows={a.prints} />
              <Statuses title="Form request status" rows={a.applications} />
            </div>
            <p className="ad-help">
              Counts show the current status of requests received during this period. Payment totals
              include amounts shops marked as received during the same dates.
            </p>
          </>
        )}
      </Data>
    </div>
  )
}
