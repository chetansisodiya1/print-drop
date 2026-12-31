import { useEffect, useState } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { ShieldCheck } from 'lucide-react'
import { api } from '../api'
import { RequestError } from '../api/types'
import { useResource } from '../api/useResource'
import { Busy, Logo, Problem } from '../components/common'
import { shopLink, type Availability, type StorageUsage } from '../model'
import { StorageBanner } from './StoragePanel'
import type { OpenQueue, ShopContext } from './context'
import { Poster } from './ShopQR'
import { ShopSettings } from './ShopSettings'
import { SignIn } from './SignIn'
import { Workspace } from './Workspace'

export function ShopArea() {
  const session = useResource('session', () => api.session())
  const [openQueue, setOpenQueue] = useState<OpenQueue>()
  const [poster, setPoster] = useState(false)
  // Remember a filename while moving between the queue and an order, without persisting it.
  const [fileQuery, setFileQuery] = useState('')
  const here = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    setPoster(false)
  }, [here.pathname])
  const member = session.value
  useEffect(() => {
    if (
      !member?.shop ||
      member.restriction ||
      !/^\/dashboard(?:\/orders\/[^/]+)?\/?$/.test(here.pathname)
    ) {
      setFileQuery('')
    }
  }, [here.pathname, member])
  const storage = useResource<StorageUsage | Availability | null>(
    'storage/' + member?.role + '/' + member?.shop?.slug + '/' + Boolean(member?.restriction),
    async () =>
      !member?.shop || member.restriction
        ? null
        : member.role === 'OWNER'
          ? api.storage()
          : api.availability(),
    !!member?.shop && !member.restriction,
  )
  // The existing availability poll also notices remote suspension, revocation and logout.
  const reloadSession = session.reload
  useEffect(() => {
    if (storage.error instanceof RequestError && [401, 403].includes(storage.error.status))
      void reloadSession()
  }, [storage.error, reloadSession])
  const signIn = here.pathname === '/sign-in'
  const from = here.state?.from
  const destination =
    typeof from === 'string' && /^\/dashboard(?:[/?]|$)/.test(from) ? from : '/dashboard'
  async function signOut() {
    await api.signOut()
    session.set(null)
    void navigate('/sign-in', { replace: true })
  }
  if (session.error && member === undefined)
    return (
      <Problem title="Couldn’t open your workspace" error={session.error} retry={session.reload} />
    )
  if (member === undefined) return <Busy>Opening your workspace…</Busy>
  if (!member) {
    if (!signIn)
      return <Navigate to="/sign-in" replace state={{ from: here.pathname + here.search }} />
    return (
      <div className="work">
        <SignIn />
      </div>
    )
  }
  if (member.restriction) {
    return (
      <Problem
        title="Shop access paused"
        error={new Error(member.restriction)}
        retry={session.reload}
      >
        <Link to="/admin" className="btn outline">
          Admin panel
        </Link>
        <button className="btn ghost" onClick={() => void signOut()}>
          Sign out
        </button>
      </Problem>
    )
  }
  if (!member.shop) {
    if (member.role !== 'OWNER')
      return (
        <Problem
          title="No shop assigned"
          error={new Error('Ask the shop owner to add you as a staff member.')}
        >
          <button className="btn outline" onClick={() => void signOut()}>
            Sign out
          </button>
        </Problem>
      )
    if (member.intake?.registrationOpen === false)
      return (
        <Problem
          title="New shop registrations are paused"
          error={new Error('You can check again later or open the admin panel.')}
          retry={session.reload}
        >
          <Link to="/admin" className="btn outline">
            Admin panel
          </Link>
          <button className="btn ghost" onClick={() => void signOut()}>
            Sign out
          </button>
        </Problem>
      )
    if (here.pathname !== '/setup') return <Navigate to="/setup" replace />
    return (
      <div className="work onboarding">
        <header className="setuphead">
          <Logo />
          <Link className="btn ghost small" to="/admin">
            <ShieldCheck size={16} /> Admin panel
          </Link>
        </header>
        <main className="workarea">
          <ShopSettings
            create
            intake={member.intake}
            shopOrigin={member.shopOrigin}
            back={signOut}
            saved={(shop) => session.set({ ...member, shop })}
          />
        </main>
      </div>
    )
  }
  if (here.pathname === '/setup') return <Navigate to="/dashboard/settings" replace />
  if (signIn) return <Navigate to={destination} replace />
  const shop = member.shop
  const link = shopLink(shop.slug, member.shopOrigin)
  const showPoster = () => setPoster(true)
  const context: ShopContext = {
    fileQuery,
    setFileQuery,
    setOpenQueue,
    shop,
    member,
    storage,
    link,
    showPoster,
    saved: (shop) => session.set({ ...member, shop }),
  }
  return (
    <div className="work workspace">
      <Workspace context={context} openQueue={openQueue} signOut={signOut} />
      <main className="workarea">
        {storage.value && <StorageBanner data={storage.value} />}
        <Outlet context={context} />
      </main>
      {poster && <Poster shop={shop} link={link} close={() => setPoster(false)} />}
    </div>
  )
}
