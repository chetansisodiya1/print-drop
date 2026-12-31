import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  BadgeCheck,
  BriefcaseBusiness,
  CalendarClock,
  ExternalLink,
  FileText,
  GraduationCap,
  Store,
} from 'lucide-react'
import { Link } from 'react-router'
import { Logo } from '../components/common'
import { shopPath } from '../model'
import { money } from '../payments/PaymentPanel'
import {
  calendar,
  dateTime,
  day,
  isClosed,
  limitKB,
  noticeOnly,
  passed,
  payable,
  paperForm,
  statuses,
  type Attribution,
  type Definition,
  type Fees,
  type Slot,
  type Status,
} from './model'

export function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const refresh = () => setNow(Date.now())
    const interval = window.setInterval(refresh, 30_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return now
}

export function CustomerShell({
  shop,
  children,
}: {
  shop: { slug: string; name: string }
  children: ReactNode
}) {
  return (
    <div className="fa fa-public">
      <main className="fa-stack">{children}</main>
      <footer className="fa-mast">
        <Link to={shopPath(shop.slug)} aria-label="PrintDrop home">
          <Logo />
        </Link>
        <Link className="fa-back" to={shopPath(shop.slug)}>
          <Store size={16} />
          <span className="trunc">{shop.name}</span>
        </Link>
      </footer>
    </div>
  )
}

export function FormsBar({
  title = 'Document checklist',
  back = 'All forms',
  to = '.',
  onBack,
  disabled = false,
  children,
}: {
  title?: string
  back?: string
  to?: string
  onBack?: () => void
  disabled?: boolean
  children?: ReactNode
}) {
  return (
    <header className="forms-bar">
      {onBack ? (
        <button
          type="button"
          className="iconbtn form-back"
          aria-label={back}
          title={back}
          disabled={disabled}
          onClick={onBack}
        >
          <ArrowLeft size={20} />
        </button>
      ) : (
        <Link
          className="iconbtn form-back"
          aria-label={back}
          title={back}
          to={to}
          replace={to === '.'}
        >
          <ArrowLeft size={20} />
        </Link>
      )}
      <b>{title}</b>
      {children}
    </header>
  )
}

export function FormSymbol({ kind }: { kind: Definition['kind'] }) {
  const Icon =
    kind === 'VACANCY' ? BriefcaseBusiness : kind === 'SCHOLARSHIP' ? GraduationCap : FileText
  return (
    <span className="form-symbol">
      <Icon size={23} />
    </span>
  )
}

export function OfficialLinks({
  form,
  attribution,
  publisher,
}: {
  form: Definition
  attribution?: Attribution | null
  publisher?: string | null
}) {
  if (attribution && form.kind === 'VACANCY')
    return (
      <div className="fa-actions fa-links">
        <a
          className="textlink"
          href={attribution.article}
          target="_blank"
          rel="noopener noreferrer"
        >
          Read on {publisher} <ExternalLink size={14} />
        </a>
        <small>Published {calendar(form.verifiedOn)}</small>
      </div>
    )
  return (
    <div className="fa-actions fa-links">
      <a className="textlink" href={form.source} target="_blank" rel="noopener noreferrer">
        {attribution ? 'Official website' : 'Official notice'} <ExternalLink size={14} />
      </a>
      {attribution?.noticePdf && attribution.noticePdf !== form.source && (
        <a
          className="textlink"
          href={attribution.noticePdf}
          target="_blank"
          rel="noopener noreferrer"
        >
          Scheme guidelines <ExternalLink size={14} />
        </a>
      )}
      {form.apply !== form.source && (
        <a className="textlink" href={form.apply} target="_blank" rel="noopener noreferrer">
          {paperForm(form) || form.apply.includes('.pdf#page=') || /\.docx?$/i.test(form.apply)
            ? 'Application form'
            : 'Application portal'}{' '}
          <ExternalLink size={14} />
        </a>
      )}
      <small className="row">
        {!attribution && !noticeOnly(form) && <BadgeCheck size={15} />}
        {attribution
          ? publisher + ' · Checked'
          : noticeOnly(form)
            ? 'Notice updated'
            : form.id === 'udyam'
              ? 'Last checked'
              : 'Verified'}{' '}
        <time dateTime={form.verifiedOn}>{calendar(form.verifiedOn)}</time>
      </small>
    </div>
  )
}

export function Deadline({
  at,
  now,
  compact = false,
  done = false,
}: {
  at: string | null
  now: number
  compact?: boolean
  done?: boolean
}) {
  if (!at) return compact ? <small>No fixed date</small> : null
  const past = passed(at, now)
  // Notices giving just a date use the final second of that day in India.
  const dateOnly = day(Date.parse(at) + 1000) !== day(at)
  const soon = !done && Date.parse(at) - now <= 48 * 60 * 60 * 1000
  const label = done
    ? 'Portal deadline'
    : past
      ? 'Deadline passed'
      : day(at) === day(now)
        ? 'Last date today'
        : soon
          ? 'Closing soon'
          : 'Last date'
  return (
    <div
      className={'fa-deadline' + (soon ? (past ? ' fa-overdue' : ' fa-soon') : '')}
      title={compact ? label + ' · ' + (dateOnly ? calendar(at) : dateTime(at)) : undefined}
    >
      <CalendarClock size={15} />
      <span>
        <span className={compact ? 'deadline-label' : undefined}>{label} </span>
        <time dateTime={at}>{dateOnly || compact ? calendar(at) : dateTime(at)}</time>
      </span>
    </div>
  )
}

export function StatusBadge({ status }: { status: Status }) {
  const tone =
    status === 'COMPLETED' || status === 'APPROVED' || status === 'SUBMITTED'
      ? 'green'
      : isClosed(status)
        ? 'gray'
        : ['NEEDS_DOCUMENT', 'REVIEW'].includes(status)
          ? 'amber'
          : status === 'NEW'
            ? 'orange'
            : 'blue'
  return <span className={'fa-chip fa-' + tone}>{statuses[status]}</span>
}

export function FileRequirements({ doc, maxMB }: { doc: Slot; maxMB: number }) {
  const kb = limitKB(doc, maxMB)
  return (
    <div className="fa-compact">
      {doc.need === 'VERIFY' ? (
        <small>Keep for verification. No upload needed.</small>
      ) : (
        <small>
          {doc.formats.join(', ')} · Up to{' '}
          {kb % 1024 === 0 ? kb / 1024 + ' MB' : kb.toLocaleString('en-IN') + ' KB'}
        </small>
      )}
      {doc.hint && <small>{doc.hint}</small>}
    </div>
  )
}

export function FeeBreakdown({
  fees,
  estimated = false,
  unknown = false,
  total = payable(fees),
}: {
  fees: Fees
  estimated?: boolean
  unknown?: boolean
  total?: number
}) {
  return (
    <div className="fa-compact">
      <dl className="fa-fees">
        <div>
          <dt>Government / portal fee</dt>
          <dd>{unknown ? 'To confirm' : money(fees.portal)}</dd>
        </div>
        {fees.portalPaid && (
          <div className="ok">
            <dt>Already paid to portal</dt>
            <dd>{unknown ? 'Excluded' : '−' + money(fees.portal)}</dd>
          </div>
        )}
        <div>
          <dt>Form-filling fee</dt>
          <dd>{money(fees.shop)}</dd>
        </div>
        <div>
          <dt>Print, scan &amp; extras{fees.extrasNote && <small>{fees.extrasNote}</small>}</dt>
          <dd>{money(fees.extras)}</dd>
        </div>
        <div>
          <dt>{estimated ? 'Estimated total' : 'Total payable'} to shop</dt>
          <dd>{money(total)}</dd>
        </div>
      </dl>
      {unknown && !fees.portalPaid && (
        <small>Any applicable portal fee will be confirmed before you approve.</small>
      )}
    </div>
  )
}
