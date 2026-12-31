import { useEffect, useState, type ReactNode, type PropsWithChildren } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy as CopyIcon,
  RefreshCw,
  Search,
  SearchX,
  type LucideIcon,
} from 'lucide-react'
import { Link } from 'react-router'
import { Alert, Busy, Copy, Dialog, Select, useFeedback } from '../components/common'
import { message } from '../api/types'
import { appleKeyboard, useSearchShortcut } from '../components/useSearchShortcut'
import { change, type Page } from './api'

export const number = (n: number) => n.toLocaleString('en-IN')
export const money = (paise: number) =>
  (paise / 100).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })
export function bytes(n: number) {
  const i = n >= 1024 ** 3 ? 3 : n >= 1024 ** 2 ? 2 : n >= 1024 ? 1 : 0
  return (
    (n / 1024 ** i).toLocaleString('en-IN', { maximumFractionDigits: 2 }) +
    ' ' +
    ['B', 'KB', 'MB', 'GB'][i]
  )
}
export const when = (date: string | null) =>
  date
    ? new Date(date).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      })
    : 'Never'
export const shortDay = (date: string) =>
  new Date(date + 'T00:00:00+05:30').toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  })
export const words = (name: string) => name[0] + name.slice(1).toLowerCase().replaceAll('_', ' ')

export function Heading({
  title,
  description,
  children,
}: PropsWithChildren<{ title: string; description?: string }>) {
  return (
    <div className="ad-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  )
}

export function Avatar({ name }: { name: string }) {
  const names = name.trim().split(/\s+/u)
  const initials = [names[0], names.length > 1 ? names.at(-1) : '']
    .map((word) => Array.from(word || '')[0])
    .join('')
    .toUpperCase()
  return (
    <span className="ad-avatar" aria-hidden="true">
      {initials || 'A'}
    </span>
  )
}

export type Tone = 'neutral' | 'good' | 'bad' | 'warn' | 'blue' | 'warm'

export function IconTile({
  icon: Icon,
  tone = 'warm',
  size = 'medium',
}: {
  icon: LucideIcon
  tone?: Tone
  size?: 'small' | 'medium' | 'large'
}) {
  return (
    <span className={'ad-tile ad-' + tone + ' ad-' + size} aria-hidden="true">
      <Icon size={size === 'small' ? 17 : size === 'large' ? 25 : 20} />
    </span>
  )
}

export function Badge({
  tone = 'neutral',
  dot = false,
  children,
}: PropsWithChildren<{ tone?: Tone; dot?: boolean }>) {
  return (
    <span className={'ad-badge ad-' + tone}>
      {dot && <i aria-hidden="true" />}
      {children}
    </span>
  )
}

export function Refresh({
  data,
  label,
  compact = false,
}: {
  data: { pending: boolean; reload: () => void }
  label: string
  compact?: boolean
}) {
  return (
    <button
      className={compact ? 'ad-link ad-subtle' : 'btn outline'}
      aria-label={label}
      disabled={data.pending}
      onClick={() => void data.reload()}
    >
      <RefreshCw size={compact ? 15 : 17} className={data.pending ? 'spin' : undefined} />
      Refresh
    </button>
  )
}

export function AccountId({ value, label = 'Account ID' }: { value: string; label?: string }) {
  return (
    <div className="ad-account">
      <code>{value}</code>
      <Copy value={value} label={label} className="iconbtn">
        <CopyIcon size={15} />
      </Copy>
    </div>
  )
}

export function Data<T>({
  data,
  children,
}: {
  data: { error?: unknown; value?: T; reload: () => void }
  children: (value: T) => ReactNode
}) {
  if (data.error) return <Alert retry={data.reload}>{message(data.error)}</Alert>
  return data.value === undefined ? <Busy>Loading…</Busy> : children(data.value)
}

export function CodeInput({
  value,
  set,
  segmented = false,
}: {
  value: string
  set: (s: string) => void
  segmented?: boolean
}) {
  return (
    <label className={segmented ? 'ad-pin' : 'ad-label'}>
      {segmented ? (
        <span className="ad-pin-cells" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i}>{value[i] ?? ''}</span>
          ))}
        </span>
      ) : (
        'Authenticator code'
      )}
      <input
        className="field ad-otp"
        autoComplete="one-time-code"
        type="text"
        inputMode="numeric"
        aria-label="Authenticator code"
        required
        pattern="[0-9]{6}"
        maxLength={6}
        placeholder={segmented ? undefined : '000000'}
        value={value}
        onChange={(e) => set(e.target.value.replace(/\D/g, '').slice(0, 6))}
      />
      {!segmented && <small>Use a fresh six-digit code from your PrintDrop entry.</small>}
    </label>
  )
}

export function Toggle({
  label,
  hint,
  checked,
  change,
}: {
  label: string
  hint: string
  checked: boolean
  change: (v: boolean) => void
}) {
  return (
    <label className="ad-switch">
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        onChange={(e) => change(e.target.checked)}
      />
    </label>
  )
}

export function Confirm({
  title,
  children,
  action,
  path,
  body,
  close,
  danger = false,
  verify = false,
  reason = true,
  done,
}: PropsWithChildren<{
  title: string
  action: string
  path: string
  body: Record<string, unknown>
  close: () => void
  danger?: boolean
  verify?: boolean
  reason?: boolean
  done?: () => void
}>) {
  const [note, setNote] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const notify = useFeedback()
  return (
    <Dialog className="ad-dialog" title={title} close={close} busy={busy}>
      <form
        className="ad-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          setBusy(true)
          setError('')
          try {
            await change(path, {
              ...body,
              ...(verify ? { code } : {}),
              ...(reason ? { reason: note.trim() } : {}),
            })
            notify('Changes saved')
            done?.()
            close()
          } catch (err) {
            setError(message(err))
            setCode('')
            setBusy(false)
          }
        }}
      >
        {children}
        {reason && (
          <label className="ad-label">
            Reason for the activity log
            <input
              className="field"
              maxLength={160}
              required
              placeholder="Brief reason, without personal details"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        )}
        {verify && <CodeInput value={code} set={setCode} />}
        {error && <Alert>{error}</Alert>}
        <div className="ad-actions">
          <button type="button" className="btn outline" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button
            className={'btn ' + (danger ? 'critical' : 'primary')}
            disabled={busy || (reason && !note.trim()) || (verify && code.length !== 6)}
          >
            {!danger && <Check size={16} />}
            {busy ? 'Saving…' : action}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

export function ShopScope({ shop, children }: PropsWithChildren<{ shop: string | null }>) {
  return shop ? (
    <div className="ad-between">
      <Link className="ad-link" to={'/admin/shops/' + encodeURIComponent(shop)}>
        <ArrowLeft size={16} /> Shop details
      </Link>
      <Link className="ad-link" to={{ search: '' }}>
        {children}
      </Link>
    </div>
  ) : null
}

export function useList(initialFilter = 'all') {
  const [term, setTerm] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(initialFilter)
  const [page, setPage] = useState(1)
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1)
      setQuery(term.trim())
    }, 250)
    return () => clearTimeout(timer)
  }, [term])
  const params = new URLSearchParams({ q: query, page: String(page) })
  if (filter !== 'all') params.set('filter', filter)
  return {
    term,
    setTerm,
    filter,
    setPage,
    params,
    select: (f: string) => {
      setFilter(f)
      setPage(1)
    },
  }
}

export function SearchBar({
  list,
  label,
  filters,
  children,
}: PropsWithChildren<{
  list: Pick<ReturnType<typeof useList>, 'term' | 'setTerm' | 'select' | 'filter'>
  label: string
  filters?: [string, string][]
}>) {
  const input = useSearchShortcut()
  return (
    <div className="ad-search">
      <label className="search">
        <Search size={17} />
        <input
          ref={input}
          type="search"
          aria-keyshortcuts={appleKeyboard ? 'Meta+K' : 'Control+K'}
          placeholder={label}
          aria-label={label}
          value={list.term}
          maxLength={100}
          onChange={(e) => list.setTerm(e.target.value)}
        />
        <kbd aria-hidden="true">{appleKeyboard ? '⌘ K' : 'Ctrl K'}</kbd>
      </label>
      {filters && (
        <>
          <div className="ad-filters" role="group" aria-label="Filter results">
            {filters.map(([id, name]) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === list.filter}
                onClick={() => list.select(id)}
              >
                {name}
              </button>
            ))}
          </div>
          <Select
            options={filters}
            label="Filter results"
            value={list.filter}
            change={list.select}
          />
        </>
      )}
      {children}
    </div>
  )
}

export function Table({
  label,
  columns,
  children,
}: PropsWithChildren<{ label: string; columns: string[] }>) {
  return (
    <table className="ad-table" aria-label={label}>
      <thead>
        <tr>
          {columns.map((title) => (
            <th key={title} scope="col">
              {title || <span className="sr">Actions</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

export function Results<T>({
  page,
  setPage,
  children,
  empty = 'No matching results',
  footer,
  unit,
}: PropsWithChildren<{
  page: Page<T>
  setPage: (page: number) => void
  empty?: string
  footer?: ReactNode
  unit?: string
}>) {
  const pages = Math.max(1, Math.ceil(page.total / page.size))
  useEffect(() => {
    if (page.page > pages) setPage(pages)
  }, [pages, page.page, setPage])
  return (
    <>
      {page.items.length ? (
        <div className="ad-rows">{children}</div>
      ) : (
        <div className="ad-empty" role="status">
          <SearchX size={23} />
          <strong>{empty}</strong>
        </div>
      )}
      <div className="ad-pagination">
        <small aria-live="polite">
          {pages > 1 && (
            <>
              {number((page.page - 1) * page.size + 1)}–
              {number(Math.min(page.page * page.size, page.total))} of{' '}
            </>
          )}
          {number(page.total)}
          {unit && ' ' + unit + (page.total === 1 ? '' : 's')}
        </small>
        {pages > 1 && (
          <div>
            <button
              className="iconbtn"
              aria-label="Previous page"
              disabled={page.page <= 1}
              onClick={() => setPage(page.page - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <span>
              {page.page} / {pages}
            </span>
            <button
              className="iconbtn"
              aria-label="Next page"
              disabled={page.page >= pages}
              onClick={() => setPage(page.page + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        )}
        {footer}
      </div>
    </>
  )
}
