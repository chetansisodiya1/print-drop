import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router'
import {
  ArrowLeft,
  ChartNoAxesCombined,
  ChevronsUpDown,
  Clock3,
  Database,
  LayoutGrid,
  ListChecks,
  LockKeyhole,
  LogOut,
  Menu,
  RadioTower,
  Settings2,
  ShieldCheck,
  Store,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { api, notifyChange } from '../api'
import { message } from '../api/types'
import { useResource } from '../api/useResource'
import { Alert, Busy, Dialog, Logo, Problem, Title } from '../components/common'
import { accessChanged, security, session, type Access } from './api'
import { AccessGate } from './Access'
import { OverviewPage, ActivityPage } from './Reports'
import { Shops, ShopDetails, Members } from './Shops'
import { Admins, Events } from './Admins'
import { Sources, Storage, Settings } from './Platform'
import { Avatar, IconTile } from './shared'
import './admin.css'

const navigation: [string, string, LucideIcon][] = [
  ['', 'Overview', LayoutGrid],
  ['shops', 'Shops', Store],
  ['members', 'Members', UsersRound],
  ['activity', 'Orders & payments', ChartNoAxesCombined],
  ['storage', 'Storage', Database],
  ['sources', 'Form sources', RadioTower],
  ['admins', 'Admins', ShieldCheck],
  ['events', 'Activity log', ListChecks],
  ['settings', 'Settings', Settings2],
]

function Nav({ close }: { close: () => void }) {
  return (
    <nav className="ad-nav" aria-label="Admin navigation">
      {['Platform', 'Operations'].map((section, index) => (
        <div key={section} className="ad-nav-section">
          <span>{section}</span>
          {(index ? navigation.slice(4) : navigation.slice(0, 4)).map(([path, label, Icon]) => (
            <NavLink key={path} to={path ? '/admin/' + path : '/admin'} end={!path} onClick={close}>
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  )
}

function Panel({
  access,
  lock,
  signOut,
}: {
  access: Access
  lock: () => Promise<void>
  signOut: () => Promise<void>
}) {
  const here = useLocation()
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const current =
    navigation.find(([path]) => path === here.pathname.split('/')[2])?.[1] ?? 'Overview'
  const until = new Date(access.unlockedUntil!).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  })
  const back = (
    <Link className="ad-return" to="/dashboard">
      <ArrowLeft size={16} />
      Back to PrintDrop
    </Link>
  )
  const close = () => {
    setDrawer(false)
    setMenu(false)
  }
  useEffect(close, [here.pathname])
  async function leave(signingOut = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await (signingOut ? signOut() : lock())
      close()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ad-shell">
      <Title text={current + ' · Admin'} />
      <aside className="ad-rail">
        <Link className="ad-brand" to="/admin">
          <Logo />
        </Link>
        <Nav close={close} />
        {back}
        <div className="ad-rail-foot">
          <div className="ad-verified">
            <ShieldCheck size={19} />
            <span>
              <strong>2FA verified</strong>
              <small>Locks at {until}</small>
            </span>
          </div>
          <button className="ad-profile" aria-label="Admin account" onClick={() => setMenu(true)}>
            <Avatar name={access.name} />
            <span>
              <strong>{access.name}</strong>
              <small>Platform admin</small>
            </span>
            <ChevronsUpDown size={16} />
          </button>
        </div>
      </aside>
      <div className="ad-layout">
        <header className="ad-top">
          <div className="ad-identity">
            <button
              className="iconbtn ad-mobile"
              aria-label="Open admin menu"
              aria-haspopup="dialog"
              onClick={() => setDrawer(true)}
            >
              <Menu size={20} />
            </button>
            <IconTile icon={ShieldCheck} tone="neutral" size="small" />
            <strong>Platform admin</strong>
          </div>
          <div className="ad-security">
            <small>
              <Clock3 size={15} /> Locks at {until}
            </small>
            <button className="btn outline small" disabled={busy} onClick={() => void leave()}>
              <LockKeyhole size={17} />
              Lock
            </button>
            <button
              className="ad-mobile"
              aria-label="Admin account"
              aria-haspopup="dialog"
              onClick={() => setMenu(true)}
            >
              <Avatar name={access.name} />
            </button>
          </div>
        </header>
        <main className="ad-main">
          {error && <Alert>{error}</Alert>}
          <Routes>
            <Route index element={<OverviewPage />} />
            <Route path="shops" element={<Shops key={here.search} />} />
            <Route path="shops/:id" element={<ShopDetails />} />
            <Route path="members" element={<Members key={here.search} />} />
            <Route path="activity" element={<ActivityPage />} />
            <Route path="storage" element={<Storage />} />
            <Route path="sources" element={<Sources />} />
            <Route path="admins" element={<Admins accountId={access.accountId} />} />
            <Route path="events" element={<Events key={here.search} />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Routes>
          <div className="ad-mobile">{back}</div>
        </main>
      </div>
      {drawer && (
        <Dialog title="Admin menu" className="ad-drawer" close={close}>
          <Nav close={close} />
          {back}
        </Dialog>
      )}
      {menu && (
        <Dialog title="Admin account" className="ad-dialog" close={close} busy={busy}>
          <div className="ad-stack">
            <div>
              <strong>{access.name}</strong>
              <p>Panel locks at {until}</p>
            </div>
            <Link className="btn outline" to="/dashboard">
              <ArrowLeft size={16} />
              Back to PrintDrop
            </Link>
            <button disabled={busy} className="btn outline" onClick={() => void leave()}>
              <LockKeyhole size={16} />
              Lock panel
            </button>
            <button disabled={busy} className="btn ghost" onClick={() => void leave(true)}>
              <LogOut size={16} />
              Sign out
            </button>
            {error && <Alert>{error}</Alert>}
          </div>
        </Dialog>
      )}
    </div>
  )
}

export function AdminArea() {
  const auth = useResource('admin-access', session, 20000)
  const navigate = useNavigate()
  const access = auth.value
  const { set, reload } = auth
  useEffect(() => {
    const update = () => void reload()
    accessChanged.addEventListener('locked', update)
    window.addEventListener('pageshow', update)
    return () => {
      accessChanged.removeEventListener('locked', update)
      window.removeEventListener('pageshow', update)
    }
  }, [reload])
  useEffect(() => {
    if (!access?.unlockedUntil) return
    const remaining = Date.parse(access.unlockedUntil) - Date.parse(access.serverTime)
    const timer = window.setTimeout(
      () => {
        set({ ...access, unlockedUntil: null })
        void reload()
      },
      Math.max(0, remaining),
    )
    return () => window.clearTimeout(timer)
  }, [access, reload, set])
  async function signOut() {
    await api.signOut()
    set(null)
    notifyChange()
    void navigate('/admin', { replace: true })
  }
  async function lock() {
    await security<void>('lock')
    if (access) set({ ...access, unlockedUntil: null })
    notifyChange()
  }
  if (auth.error && (access === undefined || access?.unlockedUntil))
    return <Problem title="Couldn’t verify admin access" error={auth.error} retry={reload} />
  if (access === undefined) return <Busy>Checking admin access…</Busy>
  if (!access?.unlockedUntil)
    return (
      <AccessGate
        key={access?.accountId ?? 'guest'}
        access={access}
        signOut={signOut}
        refresh={reload}
        unlocked={(next) => {
          set(next)
          notifyChange()
        }}
      />
    )
  return <Panel key={access.accountId} access={access} lock={lock} signOut={signOut} />
}
