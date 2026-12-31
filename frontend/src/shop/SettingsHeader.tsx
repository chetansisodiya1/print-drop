import { useEffect, type ReactNode } from 'react'
import { Link, useBlocker, useLocation } from 'react-router'
import { Dialog } from '../components/common'

const sections = [
  ['', 'Shop profile'],
  ['/services', 'Print rates'],
  ['/services#payments', 'Payments & team'],
  ['#storage', 'Storage'],
]

export function SettingsHeader({ children }: { children?: ReactNode }) {
  const { pathname, hash } = useLocation()
  const current = pathname + (['#storage', '#payments'].includes(hash) ? hash : '')
  return (
    <div className="settings-title">
      <div className="between">
        <h1>Settings</h1>
        {children}
      </div>
      <nav aria-label="Shop settings" className="settings-tabs">
        {sections.map(([path, label]) => {
          const to = '/dashboard/settings' + path
          return (
            <Link to={to} key={to} aria-current={current === to ? 'page' : undefined}>
              {label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}

export function SettingsGuard({
  changed,
  pending,
  creating = false,
}: {
  changed: boolean
  pending: boolean
  creating?: boolean
}) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !creating &&
      changed &&
      currentLocation.pathname !== nextLocation.pathname &&
      nextLocation.pathname !== '/sign-in',
  )
  useEffect(() => {
    if (!changed) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])
  return blocker.state === 'blocked' ? (
    <Dialog title="Leave settings?" close={() => blocker.reset()}>
      <p>
        {pending
          ? 'Your changes are still being saved. Wait for confirmation before leaving.'
          : changed
            ? 'Your changes won’t apply to the shop unless you save them.'
            : 'Your settings have been saved.'}
      </p>
      <div className="ask-btns">
        <button type="button" onClick={() => blocker.reset()} className="btn outline">
          Stay here
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => blocker.proceed()}
          className={changed ? 'btn critical' : 'btn primary'}
        >
          {changed ? 'Discard and leave' : 'Continue'}
        </button>
      </div>
    </Dialog>
  ) : null
}
