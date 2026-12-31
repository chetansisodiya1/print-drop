import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ArrowRight, ChevronRight, CircleHelp, ShieldCheck } from 'lucide-react'
import { Alert, Dialog, Logo, Title } from '../components/common'
import chetqn from '../assets/chetqn.svg'
import { SignInScene } from './SignInScene'
import './sign-in.css'

function ShopQRIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.3 7.4V4.5q0-2.2 2.2-2.2h2.9m9.2 0h2.9q2.2 0 2.2 2.2v2.9m0 9.2v2.9q0 2.2-2.2 2.2h-2.9m-9.2 0H4.5q-2.2 0-2.2-2.2v-2.9" />
      <g strokeWidth="1.65">
        <rect x="6.4" y="6.4" width="3.8" height="3.8" rx=".5" />
        <rect x="13.8" y="6.4" width="3.8" height="3.8" rx=".5" />
        <rect x="6.4" y="13.8" width="3.8" height="3.8" rx=".5" />
        <path d="M14 17.7V14h3.7M17.6 17.6h.05" />
      </g>
    </svg>
  )
}

type HelpTopic = 'access' | 'qr'

function SignInHelp({
  topic,
  showQR,
  close,
}: {
  topic: HelpTopic
  showQR: () => void
  close: () => void
}) {
  const access = topic === 'access'
  return (
    <Dialog
      key={topic}
      title={access ? 'Sign-in help' : 'Using a shop QR'}
      prefix={<span className="help-symbol">{access ? <CircleHelp /> : <ShopQRIcon />}</span>}
      className="login-dialog"
      close={close}
    >
      <div className="help-content">
        {access ? (
          <>
            <h3>Shop owners</h3>
            <p>
              Use your shop’s Chetqn Auth account. On your first visit, you’ll set up your shop
              after signing in.
            </p>
            <h3>Staff</h3>
            <p>
              Use the account your shop owner added. If you can’t see the shop, ask them to check
              your access.
            </p>
            <button type="button" className="help-question" onClick={showQR}>
              Here to print or fill a form? <ChevronRight />
            </button>
          </>
        ) : (
          <>
            <p>You can send a print order or request help with a form without an account.</p>
            <ol>
              <li>
                Scan the QR code at the counter with your phone’s camera or open the shop link.
              </li>
              <li>
                Choose <b>Print documents</b> or <b>Online forms</b>.
              </li>
              <li>Add your files, review the details and send the request to the shop.</li>
            </ol>
          </>
        )}
      </div>
      <button type="button" className="help-done" onClick={close}>
        Got it
      </button>
    </Dialog>
  )
}

function AuthButton() {
  const [opening, setOpening] = useState(false)
  useEffect(() => {
    if (!opening) return
    // Always navigate even if the browser skips the paper plane animation.
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => window.location.assign('/auth/login'), reduced ? 0 : 950)
    // Only Back/Forward restores need a reset. The initial page can still be loading on click.
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(false)
    }
    window.addEventListener('pageshow', restore)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pageshow', restore)
    }
  }, [opening])

  return (
    <button
      className="login-auth"
      type="button"
      aria-busy={opening}
      disabled={opening}
      onClick={() => setOpening(true)}
    >
      <span className="auth-mark">
        <img src={chetqn} alt="" width="25" height="25" />
      </span>
      <span className="auth-label">
        {opening ? 'Opening Chetqn Auth…' : 'Continue with Chetqn Auth'}
      </span>
      <ArrowRight className="auth-arrow" />
    </button>
  )
}

export function SignIn() {
  const failed = new URLSearchParams(useLocation().search).has('error')
  const [help, setHelp] = useState<HelpTopic | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  function openHelp(topic: HelpTopic, button: HTMLButtonElement) {
    trigger.current = button
    setHelp(topic)
  }
  function closeHelp() {
    setHelp(null)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }

  return (
    <main className="login">
      <Title text="Shopkeeper sign in" />
      <div className="login-layout">
        <header className="login-head">
          <Link to="/" aria-label="PrintDrop home">
            <Logo />
          </Link>
          <button
            className="login-help"
            type="button"
            aria-haspopup="dialog"
            onClick={(event) => openHelp('access', event.currentTarget)}
          >
            <CircleHelp /> Help
          </button>
        </header>
        <SignInScene />
        <section className="login-copy" aria-labelledby="login-title">
          <h1 id="login-title">
            Welcome{' '}
            <em>
              back.
              <svg className="swoosh" viewBox="0 0 157 17" fill="none" aria-hidden="true">
                <path
                  d="M2 14C39 2 104-2 152 7c4 1 5 3.4-.5 3.4C106 7 63 7.4 5 16Q-1 16 2 14"
                  fill="currentColor"
                />
              </svg>
            </em>
          </h1>
          {failed ? (
            <Alert>Sign-in didn’t finish. Try again to open your shop.</Alert>
          ) : (
            <p className="login-lead">
              Sign in to manage your shop’s print orders, forms and payments.
            </p>
          )}
          <AuthButton />
          <div className="login-secure">
            <ShieldCheck /> Secure sign-in for owners and staff
          </div>
        </section>
        <aside className="login-tip">
          <button
            className="login-qr"
            type="button"
            aria-haspopup="dialog"
            onClick={(event) => openHelp('qr', event.currentTarget)}
          >
            <span className="qr-icon">
              <ShopQRIcon />
            </span>
            <span className="qr-copy">
              <b>Here to print or fill a form?</b>
              <span>Scan the shop QR. No login needed.</span>
            </span>
            <ChevronRight />
          </button>
        </aside>
      </div>
      {help && <SignInHelp topic={help} showQR={() => setHelp('qr')} close={closeHelp} />}
    </main>
  )
}
