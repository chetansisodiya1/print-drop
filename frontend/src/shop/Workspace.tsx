import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import {
  ArrowUpRight,
  BookOpen,
  ChevronsUpDown,
  ClipboardList,
  HardDrive,
  History,
  LogOut,
  Menu,
  Printer,
  QrCode,
  ReceiptText,
  Shapes,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  type LucideIcon,
} from 'lucide-react'
import { message } from '../api/types'
import { request } from '../api/http'
import { useResource } from '../api/useResource'
import { Alert, Dialog, Logo } from '../components/common'
import type { OpenQueue, ShopContext } from './context'
import { storageAmount } from './StoragePanel'

type Section = [path: string, title: string, icon: LucideIcon, compact?: string]
const workspace: Section[] = [
  ['', 'Print orders', Printer, 'Orders'],
  ['applications', 'Form requests', ClipboardList, 'Forms'],
  ['tools', 'Document tools', Shapes, 'Tools'],
  ['today', 'Today', ReceiptText],
  ['history', 'History', History],
]
const manage: Section[] = [
  ['catalogue', 'Catalogue', BookOpen],
  ['settings', 'Settings', SlidersHorizontal],
]

export function Workspace({
  context,
  signOut,
  openQueue,
}: {
  openQueue?: OpenQueue
  context: ShopContext
  signOut: () => Promise<void>
}) {
  const { member, shop, storage, link, showPoster } = context
  const owner = member.role === 'OWNER'
  const [popup, open] = useState<'account' | 'menu' | null>(null)
  const [error, setError] = useState('')
  const here = useLocation()
  useEffect(() => {
    open(null)
    setError('')
  }, [here.pathname])
  const counts = useResource(
    'counts/' + shop.slug,
    () => request<{ prints: number; forms: number }>('/shop/queue-counts'),
    30000,
  )
  const current = here.pathname.split('/')[2] || ''
  const section =
    current === 'orders'
      ? here.state?.from?.startsWith?.('/dashboard/history')
        ? 'history'
        : ''
      : current
  const initial =
    member.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join('')
      .toUpperCase() || 'PD'
  const meter = storage.value && 'bytes' in storage.value ? storage.value.bytes : null
  const paused = !shop.open || storage.value?.uploadsPaused
  const avatar = (
    <span className="avatar" aria-hidden="true">
      {initial}
    </span>
  )
  const identity = (
    <>
      {avatar}
      <span className="identity-copy">
        <strong>{member.name}</strong>
        <small>{owner ? 'Shop owner' : 'Staff'}</small>
      </span>
    </>
  )
  function links(items: Section[], compact = false) {
    return items.map(([path, title, Icon, short]) => {
      const queue = path === '' ? 'prints' : path === 'applications' ? 'forms' : null
      const total = queue && (queue === openQueue?.name ? openQueue.size : counts.value?.[queue])
      return (
        <Link
          key={path}
          to={'/dashboard' + (path ? '/' + path : '')}
          aria-current={section === path ? 'page' : undefined}
          onClick={() => open(null)}
        >
          <Icon size={compact ? 19 : 17} />
          <span>{compact ? short || title : title}</span>
          {!compact && !!total && <b>{total}</b>}
        </Link>
      )
    })
  }
  const navigation = (
    <nav aria-label="Shop navigation" className="desk-nav">
      <h2>Workspace</h2>
      {links(workspace)}
      {owner && (
        <>
          <h2>Manage</h2>
          {links(manage)}
        </>
      )}
    </nav>
  )
  const shopLink = (
    <Link
      className="view-shop"
      to={link.href}
      aria-label="View shop page"
      target="_blank"
      rel="noreferrer"
    >
      View shop <ArrowUpRight size={15} />
    </Link>
  )
  return (
    <>
      <aside className="desk-rail">
        <Link to="/dashboard" className="shop-brand" aria-label="PrintDrop orders">
          <Logo />
        </Link>
        {navigation}
        <div className="rail-end">
          {owner && meter && (
            <Link to="/dashboard/settings#storage" className="storage-shortcut">
              <span>
                <HardDrive size={16} />
                Storage <b>{meter.percent}%</b>
              </span>
              <span className="storage-line">
                <i style={{ width: Math.min(100, meter.percent) + '%' }} />
              </span>
              <small>
                {meter.used === undefined ? 'Budget of ' : storageAmount(meter.used) + ' of '}
                {storageAmount(meter.limit)}
                {meter.used !== undefined && ' used'}
              </small>
            </Link>
          )}
          <button
            type="button"
            className="identity"
            aria-haspopup="dialog"
            onClick={() => open('account')}
          >
            <span className="sr">Shop menu · </span>
            {identity}
            <ChevronsUpDown size={15} />
          </button>
        </div>
      </aside>
      <header className="desk-head">
        <button
          type="button"
          className="iconbtn drawer-open"
          aria-label="Open navigation"
          onClick={() => open('menu')}
        >
          <Menu size={20} />
        </button>
        <Link to="/dashboard" aria-label="PrintDrop orders" className="mobile-logo">
          <Logo />
        </Link>
        <div className="counter-name">
          <span className="well">
            <Store size={18} />
          </span>
          <strong className="trunc">{shop.name}</strong>
          <span className={'counter-open' + (paused ? ' paused' : '')}>
            <i />
            {paused ? 'Orders paused' : 'Taking orders'}
          </span>
        </div>
        <div className="counter-links">
          {shopLink}
          <button
            type="button"
            className="btn outline quick-qr"
            aria-label="Shop QR code"
            onClick={showPoster}
          >
            <QrCode size={17} />
            <span>Shop QR</span>
          </button>
          <button
            className="compact-account"
            type="button"
            aria-label={'Shop menu · ' + initial + ' · ' + member.name}
            onClick={() => open('account')}
          >
            {avatar}
          </button>
        </div>
      </header>
      <nav className="desk-dock" aria-label="Counter">
        {links(workspace.slice(0, 4), true)}
        <button
          type="button"
          className={['history', 'catalogue', 'settings'].includes(section) ? 'active' : ''}
          onClick={() => open('menu')}
        >
          <Menu size={19} />
          More
        </button>
      </nav>
      {popup && (
        <Dialog
          className="mode-account"
          title={popup === 'account' ? 'Shop account' : shop.name}
          close={() => open(null)}
        >
          {popup === 'menu' ? (
            <>
              {navigation}
              {shopLink}
            </>
          ) : (
            <>
              <div className="row accountinfo">{identity}</div>
              <p className="account-shop">{shop.name}</p>
              <Link
                className="btn outline full"
                to={link.href}
                target="_blank"
                rel="noreferrer"
                onClick={() => open(null)}
              >
                <Store size={17} />
                View shop page
              </Link>
              {owner && (
                <Link
                  className="btn outline full"
                  to="/dashboard/settings"
                  onClick={() => open(null)}
                >
                  <SlidersHorizontal size={17} />
                  Shop settings
                </Link>
              )}
              <Link to="/admin" className="btn outline full">
                <ShieldCheck size={17} />
                Admin panel
              </Link>
              <button
                type="button"
                className="btn ghost full"
                onClick={() => void signOut().catch((e) => setError(message(e)))}
              >
                <LogOut size={17} />
                Sign out
              </button>
              {error && <Alert>{error}</Alert>}
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
