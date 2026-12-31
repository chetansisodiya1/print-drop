import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  ArrowLeft,
  ArrowUpLeft,
  CircleHelp,
  Files,
  IndianRupee,
  Link2,
  MapPin,
  ShieldCheck,
  Store,
} from 'lucide-react'
import { Dialog, Logo } from '../components/common'
import { deletionNotice, plural, shopPath, type PublicShop } from '../model'
import { Rates } from '../pricing/Bill'

function Help({ shop, close }: { shop?: PublicShop; close: () => void }) {
  return (
    <Dialog title="How it works" close={close}>
      <p>No sign-in needed. Choose printing or online form filling on the shop page.</p>
      <div className="help-list">
        <div className="start">
          <span className="well">
            <Files size={19} />
          </span>
          <div>
            <h3>Choose files and print options</h3>
            <p>
              {shop
                ? `Add up to ${plural(shop.maxFiles, 'file')} of ${shop.maxFileMB} MB each.`
                : 'Add PDFs or photos.'}{' '}
              Choose copies, paper and ink for each file. For PDFs you can select individual pages.
            </p>
          </div>
        </div>
        <div className="start">
          <span className="well">
            <Link2 size={19} />
          </span>
          <div>
            <h3>Save the tracking link</h3>
            <p>
              Keep this private link to check progress or cancel before acceptance. It never shows
              your files. PrintDrop won’t send a text or email.
            </p>
          </div>
        </div>
        <div className="start">
          <span className="well">
            <Store size={19} />
          </span>
          <div>
            <h3>Collect your prints</h3>
            <p>
              Check the confirmed price on your tracking page before paying the shop. Show your
              order code at the counter within 2 hours of your order being ready.
            </p>
          </div>
        </div>
      </div>
      <div className="notice">
        <ShieldCheck size={18} />
        <span>{deletionNotice}</span>
      </div>
      <button type="button" className="btn primary full" onClick={close}>
        Got it
      </button>
      <Link className="textlink shop-link" to="/dashboard">
        <Store size={16} />
        Shopkeeper sign in
      </Link>
    </Dialog>
  )
}

interface HeaderProps {
  shop?: PublicShop
  home?: string
  back?: () => void
  title?: string
  subtitle?: string
  backLabel?: string
  disabled?: boolean
  action?: ReactNode
}

export function CustomerHeader({
  shop,
  home = shop ? shopPath(shop.slug) : '/',
  back,
  title,
  subtitle,
  backLabel = 'Back',
  disabled = false,
  action,
}: HeaderProps) {
  const [help, setHelp] = useState(false)
  return (
    <header className={'mhead' + (back ? ' with-back' : '')}>
      <Link className="customer-brand" to={home} aria-label="PrintDrop home">
        <Logo />
      </Link>
      {back && (
        <>
          <button
            type="button"
            className="iconbtn customer-back"
            aria-label={backLabel}
            onClick={back}
            disabled={disabled}
          >
            <ArrowLeft size={20} />
          </button>
          <div className="customer-step-title" title={title}>
            <b className="trunc">{title}</b>
            {subtitle && <span className="trunc">{subtitle}</span>}
          </div>
        </>
      )}
      <nav className="customer-links" aria-label="Customer">
        {back && shop && (
          <Link className="customer-shop-link" to={home}>
            <ArrowUpLeft size={16} />
            <span className="trunc">{shop.name}</span>
          </Link>
        )}
        {shop && (
          <div className="customer-rates">
            <Rates shop={shop}>
              <IndianRupee size={15} />
              <span className="wide-only">Print rates</span>
              <span className="phone-only">Rates</span>
            </Rates>
          </div>
        )}
        {action}
        <button
          type="button"
          className={'iconbtn customer-help' + (action ? ' wide-only' : '')}
          aria-label="Help"
          title="Shop information"
          onClick={() => setHelp(true)}
        >
          <CircleHelp size={20} />
        </button>
      </nav>
      {help && <Help shop={shop} close={() => setHelp(false)} />}
    </header>
  )
}

export function Address({ address }: { address: string }) {
  return (
    <div className="address">
      <MapPin size={16} />
      <span>{address}</span>
    </div>
  )
}
