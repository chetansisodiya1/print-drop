import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy as CopyIcon,
  KeyRound,
  LockKeyholeOpen,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Alert, Copy, Logo, Title } from '../components/common'
import { message } from '../api/types'
import chetqn from '../assets/chetqn.svg'
import { security, type Access } from './api'
import { AccountId, CodeInput, IconTile, when } from './shared'

type Enrollment = { secret: string; expiresAt: string }

function SetupQR({ setup, accountId }: { setup: Enrollment; accountId: string }) {
  const uri =
    'otpauth://totp/PrintDrop:' +
    encodeURIComponent(accountId) +
    '?secret=' +
    setup.secret +
    '&issuer=PrintDrop&digits=6&period=30'
  return (
    <>
      <p>
        In your authenticator app, add an account and scan this QR code. Keep this entry separate
        from Chetqn Auth.
      </p>
      <div className="ad-qr">
        <QRCodeSVG
          value={uri}
          size={180}
          marginSize={2}
          level="M"
          title="PrintDrop authenticator setup"
        />
      </div>
      <details className="ad-manual">
        <summary>Can’t scan? Enter the setup key</summary>
        <AccountId value={setup.secret} label="Setup key" />
        <small>Choose a time-based key. Setup expires {when(setup.expiresAt)} IST.</small>
      </details>
    </>
  )
}

export function AccessGate({
  access,
  refresh,
  unlocked,
  signOut,
}: {
  access: Access | null
  refresh: () => Promise<void>
  unlocked: (next: Access) => void
  signOut: () => Promise<void>
}) {
  const [setup, setSetup] = useState<Enrollment>()
  const [recovery, setRecovery] = useState('')
  const [replacing, setReplacing] = useState(false)
  const [backup, setBackup] = useState('')
  const [code, setCode] = useState('')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const failed = new URLSearchParams(useLocation().search).has('error')
  const invited = Boolean(access?.inviteUntil)
  useEffect(() => {
    if (!setup) return
    const remaining = Date.parse(setup.expiresAt) - Date.parse(access?.serverTime ?? '')
    const timer = setTimeout(
      () => {
        setSetup(undefined)
        setCode('')
        setError('Setup expired. Start again for a new QR code.')
      },
      Math.max(0, Math.min(600000, remaining)),
    )
    return () => clearTimeout(timer)
  }, [setup, access?.serverTime])

  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(message(e))
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  const start = () =>
    run(async () => {
      setSetup(
        await security<Enrollment>(
          'start',
          replacing ? { recoveryKey: backup.trim().toLowerCase() } : {},
        ),
      )
      setBackup('')
      setCode('')
    })

  function cancel() {
    setReplacing(false)
    setSetup(undefined)
    setBackup('')
    setKey('')
    setCode('')
    setError('')
  }

  let title: string
  let body: ReactNode
  if (!access) {
    title = 'Admin sign in'
    body = (
      <>
        <p>
          Use your Chetqn Auth account to manage PrintDrop. You’ll verify with your authenticator
          before the panel opens.
        </p>
        {failed && <Alert>Sign-in didn’t finish. Please try again.</Alert>}
        <a className="btn primary full" href="/auth/login?admin=1">
          <img width={22} height={22} src={chetqn} alt="" />
          Continue with Chetqn Auth
        </a>
        <small>First time here? You can set up admin access without creating a shop.</small>
      </>
    )
  } else if (recovery) {
    title = 'Save your recovery key'
    body = (
      <>
        <p>
          This key lets you replace a lost authenticator. Keep it in a password manager. It’s shown
          only once.
        </p>
        <div className="ad-recovery">
          <code>{recovery}</code>
          <Copy value={recovery} label="Recovery key" className="btn outline small">
            <CopyIcon size={15} />
            Copy key
          </Copy>
        </div>
        <label className="ad-check">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          I’ve saved my recovery key
        </label>
        <button
          className="btn primary"
          disabled={busy || !saved}
          onClick={() =>
            void run(async () => {
              await refresh()
              setRecovery('')
              setSaved(false)
            })
          }
        >
          Continue
          <ArrowRight size={16} />
        </button>
      </>
    )
  } else if (setup) {
    title = 'Scan with your authenticator'
    body = (
      <form
        className="ad-stack"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            const result = await security<{ recoveryKey: string }>('confirm', { code })
            setRecovery(result.recoveryKey)
            setCode('')
            setSetup(undefined)
            setReplacing(false)
          })
        }}
      >
        <SetupQR setup={setup} accountId={access.accountId} />
        <CodeInput value={code} set={setCode} />
        <button className="btn primary" disabled={busy || code.length !== 6}>
          <Check size={16} />
          Verify authenticator
        </button>
        <button className="textlink" type="button" disabled={busy} onClick={cancel}>
          Cancel setup
        </button>
      </form>
    )
  } else if (replacing) {
    title = 'Replace your authenticator'
    body = (
      <form
        className="ad-stack"
        onSubmit={(e) => {
          e.preventDefault()
          void start()
        }}
      >
        <p>
          Enter the recovery key you saved for PrintDrop. After verification, your old key and
          authenticator will stop working and other admin sessions will lock.
        </p>
        <label className="ad-label">
          Recovery key
          <input
            type="password"
            className="field"
            autoComplete="off"
            required
            pattern="[a-fA-F0-9]{32}"
            maxLength={32}
            value={backup}
            onChange={(e) => setBackup(e.target.value.trim())}
          />
        </label>
        <button className="btn primary" disabled={busy || backup.length !== 32}>
          Set up a new device
        </button>
        <button type="button" className="textlink" onClick={cancel} disabled={busy}>
          Cancel
        </button>
      </form>
    )
  } else if (!access.enrolled) {
    title = 'Set up two-factor authentication'
    body = (
      <>
        <p>
          Add PrintDrop to an authenticator app on your phone. When setup is complete, an admin can
          grant access using your account ID.
        </p>
        <button className="btn primary" disabled={busy} onClick={() => void start()}>
          <Smartphone size={17} />
          Set up authenticator
        </button>
        <small>
          Setting up an authenticator alone won’t grant admin access or change your shop.
        </small>
      </>
    )
  } else if (access.admin || invited) {
    title = invited ? 'Activate first admin' : 'Unlock admin panel'
    body = (
      <form
        className="ad-stack"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            const next = await security<Access>('unlock', {
              code,
              ...(invited ? { setupKey: key.trim().toLowerCase() } : {}),
            })
            setKey('')
            setCode('')
            unlocked(next)
          })
        }}
      >
        {invited ? (
          <>
            <p>Your one-time invitation expires {when(access.inviteUntil)} IST.</p>
            <label className="ad-label">
              One-time admin key
              <input
                type="password"
                className="field"
                autoComplete="off"
                required
                pattern="[a-fA-F0-9]{64}"
                maxLength={64}
                value={key}
                onChange={(e) => setKey(e.target.value.trim())}
                placeholder="Paste the key from your terminal"
              />
            </label>
          </>
        ) : (
          <p>
            Enter the six-digit code from your PrintDrop authenticator to access the panel for 15
            minutes.
          </p>
        )}
        <CodeInput value={code} set={setCode} segmented={!invited} />
        <button
          className="btn primary"
          disabled={busy || code.length !== 6 || (invited && key.length !== 64)}
        >
          <LockKeyholeOpen size={18} />
          {invited ? 'Activate admin access' : 'Unlock panel'}
        </button>
      </form>
    )
  } else {
    title = access.setupMode ? 'Activate the first admin' : 'Ready for admin access'
    body = (
      <>
        <p>
          {access.setupMode
            ? 'Run this command in the PrintDrop folder on your server. Enter your account ID in the terminal, then select Check access.'
            : 'Share only your account ID with a PrintDrop admin. They can grant access from the Admins page.'}
        </p>
        {access.setupMode && (
          <div className="ad-idbox">
            <small>Terminal command</small>
            <AccountId value={'./scripts/admin.sh ' + access.setupMode} label="Terminal command" />
          </div>
        )}
        <div className="ad-idbox">
          <small>Your account ID</small>
          <AccountId value={access.accountId} />
        </div>
        <button className="btn primary" disabled={busy} onClick={() => void run(refresh)}>
          <RefreshCw size={16} />
          Check access
        </button>
      </>
    )
  }

  return (
    <main className="ad-gate">
      <Title text={title} />
      <div className="ad-gate-flow">
        <Logo />
        <section className="ad-card ad-gate-card">
          <IconTile icon={ShieldCheck} size="large" />
          <h1>{title}</h1>
          {body}
          {error && <Alert>{error}</Alert>}
          {access?.enrolled && !recovery && !setup && !replacing && (
            <button
              className="ad-quiet"
              disabled={busy}
              onClick={() => {
                cancel()
                setReplacing(true)
              }}
            >
              <KeyRound size={14} />
              Lost your authenticator?
            </button>
          )}
          <Link className="ad-link ad-subtle" to={access ? '/dashboard' : '/sign-in'}>
            <ArrowLeft size={15} />
            Back to PrintDrop
          </Link>
        </section>
        {access && (
          <div className="ad-gate-footer">
            <span>{access.name}</span>
            <button disabled={busy} onClick={() => void run(signOut)}>
              Sign out
            </button>
          </div>
        )}
      </div>
    </main>
  )
}
