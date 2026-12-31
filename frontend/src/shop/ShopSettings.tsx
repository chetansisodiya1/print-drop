import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Info,
  LoaderCircle,
  LockKeyhole,
  MapPin,
  QrCode,
} from 'lucide-react'
import { api, notifyChange } from '../api'
import { message } from '../api/types'
import { Alert, Logo, Select, Title, useFeedback } from '../components/common'
import {
  paperSizes,
  plural,
  shopLink,
  slugify,
  type Member,
  type Paper,
  type Shop,
  type ShopLink,
} from '../model'
import folder from '../assets/folder.webp'
import printer from '../assets/printer.webp'
import { useShop } from './context'
import { SettingsGuard, SettingsHeader } from './SettingsHeader'
import { StoragePanel } from './StoragePanel'

const blank: Shop = {
  name: '',
  address: '',
  slug: '',
  open: true,
  sizes: ['A4'],
  colour: true,
  duplex: false,
  maxFileMB: 20,
  maxFiles: 5,
}

function Toggle({
  label,
  on,
  change,
  detail,
}: {
  label: string
  on: boolean
  change: (checked: boolean) => void
  detail?: string
}) {
  return (
    <div className="toggle-row">
      <div className="grow">
        <h3>{label}</h3>
        {detail && <p>{detail}</p>}
      </div>
      <button
        role="switch"
        type="button"
        aria-label={label}
        aria-checked={on}
        className="toggle"
        onClick={() => change(!on)}
      >
        <i />
      </button>
    </div>
  )
}

type SettingsProps = (
  | { create: true; shopOrigin: string | null; back: () => Promise<void> }
  | { create: false; shop: Shop; link: ShopLink; poster: () => void }
) & { saved: (shop: Shop) => void; intake?: Member['intake'] }

export function ShopSettings(props: SettingsProps) {
  const { create, saved, intake } = props
  const initial = props.create ? blank : props.shop
  const [draft, setDraft] = useState(initial)
  const [slugEdited, setSlugEdited] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const feedback = useFeedback()
  const [lastSaved, setLastSaved] = useState(initial)
  // A background refresh must not overwrite edits in progress.
  const changed = JSON.stringify(draft) !== JSON.stringify(lastSaved)
  const stale = JSON.stringify(initial) !== JSON.stringify(lastSaved)
  const active = stale && !changed ? initial : draft
  function patch(update: Partial<Shop>) {
    setError('')
    if (!changed && stale) setLastSaved(initial)
    setDraft({ ...active, ...update })
  }
  function discard() {
    setDraft(initial)
    setLastSaved(initial)
    setError('')
  }
  function size(value: Paper) {
    if (active.sizes.includes(value) && active.sizes.length === 1) {
      setError(
        'A shop needs at least one paper size. Choose another size before removing this one.',
      )
      return
    }
    const sizes = active.sizes.includes(value)
      ? active.sizes.filter((s) => s !== value)
      : [...active.sizes, value]
    patch({ sizes: paperSizes.filter((p) => sizes.includes(p)) })
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    const shop = {
      ...active,
      name: active.name.trim(),
      address: active.address.trim(),
      slug: active.slug.trim(),
    }
    if (!shop.name || !shop.address) {
      setError('Enter your shop name and full counter address.')
      return
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(shop.slug)) {
      setError('Use lowercase letters, numbers and single hyphens in the shop link.')
      return
    }
    setError('')
    setPending(true)
    try {
      const savedShop = await api.saveShop(shop, create)
      setDraft(savedShop)
      setLastSaved(savedShop)
      saved(savedShop)
      notifyChange()
      feedback(create ? 'Shop created' : 'Shop settings saved')
    } catch (e) {
      setError(message(e))
    } finally {
      setPending(false)
    }
  }
  const { hash } = useLocation()
  const storage = !create && hash === '#storage'
  const heading = create ? 'Set up your shop' : storage ? 'Storage' : 'Shop settings'
  return (
    <>
      <Title text={heading} />
      <SettingsGuard changed={changed} pending={pending} creating={create} />
      {props.create ? (
        <div className="setup-title">
          <h1>{heading}</h1>
          <p>Customers see this page when they scan your shop QR.</p>
        </div>
      ) : (
        <SettingsHeader>
          {!storage && (
            <button
              type="submit"
              form="shop-settings"
              className="btn primary"
              disabled={pending || !changed || stale}
            >
              {pending ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}Save
              settings
            </button>
          )}
        </SettingsHeader>
      )}
      {storage && (
        <div className="settings-split">
          <StoragePanel />
          <section className="box file-availability">
            <h2>File availability</h2>
            <dl>
              <div>
                <dt>Active print order</dt>
                <dd>2 hours from status change</dd>
              </div>
              <div>
                <dt>Collected print order</dt>
                <dd>1 hour</dd>
              </div>
              <div>
                <dt>Cancelled or rejected order</dt>
                <dd>30 minutes</dd>
              </div>
              <div>
                <dt>Active form request</dt>
                <dd>7 days from last update</dd>
              </div>
              <div>
                <dt>Closed form request</dt>
                <dd>24 hours</dd>
              </div>
            </dl>
            <div className="panel-tip">
              <LockKeyhole size={16} />
              Expired files are scheduled for deletion. Order and payment records stay available.
            </div>
          </section>
        </div>
      )}
      <div className="settings-layout" hidden={storage}>
        <form id="shop-settings" className="settings-form" onSubmit={save}>
          <fieldset className="settings-fields" disabled={pending}>
            <section className="box shop-info-box">
              {!create && <h2>Shop profile</h2>}
              <div className="shop-fields">
                <label>
                  Shop name
                  <input
                    autoComplete="organization"
                    placeholder="Your shop name"
                    value={active.name}
                    maxLength={55}
                    required
                    onChange={(e) =>
                      patch({
                        name: e.target.value,
                        ...(create && !slugEdited ? { slug: slugify(e.target.value) } : {}),
                      })
                    }
                  />
                </label>
                <label>
                  Address
                  <input
                    autoComplete="street-address"
                    placeholder="Shop number, street, landmark and city"
                    value={active.address}
                    required
                    maxLength={130}
                    onChange={(e) => patch({ address: e.target.value })}
                  />
                </label>
              </div>
              {create && (
                <label className="slug-field">
                  Shop link
                  <input
                    type="text"
                    className="field"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={55}
                    placeholder="your-shop"
                    required
                    value={active.slug}
                    onChange={(e) => {
                      setSlugEdited(true)
                      patch({ slug: e.target.value.toLowerCase().replace(/\s+/g, '-') })
                    }}
                  />
                  <small>
                    {shopLink(active.slug || 'your-shop', props.shopOrigin).href}
                    <br />
                    Renaming your shop keeps this link.
                  </small>
                </label>
              )}
              <Toggle
                label="Accept new orders"
                on={active.open}
                change={(open) => patch({ open })}
                detail={
                  active.open
                    ? 'Allow print jobs and form PDFs.'
                    : 'New requests are paused. Existing orders stay in the queue.'
                }
              />
              {props.create ? (
                <a className="btn primary full next-options" href="#print-options">
                  Choose print options <ArrowRight size={17} />
                </a>
              ) : (
                <div className="settings-qr">
                  <span>
                    <QrCode size={23} />
                  </span>
                  <div className="grow">
                    <h3>One shop QR</h3>
                    <p>Print orders and form filling</p>
                  </div>
                  <button type="button" className="btn outline small" onClick={props.poster}>
                    View QR <ArrowUpRight size={15} />
                  </button>
                  <Link
                    to={props.link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="textlink mobile-shop-link"
                  >
                    View shop page <ArrowUpRight size={14} />
                  </Link>
                </div>
              )}
            </section>
            <section className="box preferences" id="print-options">
              <h2>Available print options</h2>
              <div className="paper-sizes">
                <span>Paper sizes</span>
                <div role="group" aria-label="Paper sizes">
                  {paperSizes.map((k) => (
                    <button
                      type="button"
                      key={k}
                      aria-pressed={active.sizes.includes(k)}
                      className={'size-btn' + (active.sizes.includes(k) ? ' checked' : '')}
                      onClick={() => size(k)}
                    >
                      {active.sizes.includes(k) && <Check size={14} />}
                      {k}
                    </button>
                  ))}
                </div>
              </div>
              <Toggle
                label="Colour printing"
                detail="Offer colour alongside black & white."
                on={active.colour}
                change={(colour) => patch({ colour })}
              />
              <Toggle
                label="Double-sided printing"
                detail="Print on both sides when requested."
                on={active.duplex}
                change={(duplex) => patch({ duplex })}
              />
              <div className="limits">
                <label className="lim">
                  Max files per order
                  <Select
                    label="Max files per order"
                    value={String(active.maxFiles)}
                    options={[1, 2, 3, 4, 5].map((n) => [String(n), String(n)])}
                    change={(v) => patch({ maxFiles: Number(v) })}
                  />
                </label>
                <label className="lim">
                  Max file size
                  <Select
                    label="Max file size"
                    value={String(active.maxFileMB)}
                    options={[5, 10, 15, 20].map((n) => [String(n), n + ' MB'])}
                    change={(v) => patch({ maxFileMB: Number(v) })}
                  />
                </label>
              </div>
              {intake &&
                (active.maxFiles > intake.maxFiles || active.maxFileMB > intake.maxFileMB) && (
                  <small role="status">
                    PrintDrop currently allows up to{' '}
                    {plural(Math.min(active.maxFiles, intake.maxFiles), 'file')} per order and{' '}
                    {Math.min(active.maxFileMB, intake.maxFileMB)} MB per file. Your preferences
                    stay saved.
                  </small>
                )}
              <div className="panel-tip">
                <Info size={17} />
                Customers see these options on new orders.
              </div>
            </section>
          </fieldset>
          {error && <Alert>{error}</Alert>}
          {changed && stale && (
            <Alert>
              Shop settings changed in another tab. Discard your edits to load the latest options.
            </Alert>
          )}
          <div className="savebar" hidden={!create && !changed}>
            {props.create ? (
              <button
                type="button"
                disabled={pending}
                className="btn ghost"
                onClick={() => void props.back().catch((e) => setError(message(e)))}
              >
                Back
              </button>
            ) : (
              <button
                type="button"
                disabled={pending || !changed}
                className="btn ghost"
                onClick={discard}
              >
                Discard changes
              </button>
            )}
            {create && (
              <button type="submit" className="btn primary" disabled={pending}>
                {pending && <LoaderCircle size={16} className="spin" />}
                Create shop <ArrowRight size={16} />
              </button>
            )}
          </div>
        </form>
        {props.create && (
          <aside className="setup-preview" aria-label="Live customer preview">
            <span>Customer preview</span>
            <div className="sample-shop">
              <Logo />
              <h2>{active.name.trim() || 'Your shop name'}</h2>
              <p>
                <MapPin size={14} />
                {active.address.trim() || 'Counter address'}{' '}
                <b className={active.open ? '' : 'paused'}>{active.open ? 'Open now' : 'Paused'}</b>
              </p>
              <div className="sample-print">
                <img src={printer} alt="" />
                <strong>
                  Print
                  <br />
                  documents
                </strong>
                <small>PDF, JPG or PNG</small>
                <span>
                  Add files <ArrowUpRight size={14} />
                </span>
              </div>
              <div className="sample-forms">
                <img src={folder} alt="" />
                <strong>Online forms</strong>
                <small>Vacancies & scholarships</small>
                <b>
                  Find a form <ArrowRight size={13} />
                </b>
              </div>
            </div>
            {!props.shopOrigin && (
              <p>
                Available on this computer. Your QR code will be ready when the shop is on a public
                HTTPS site.
              </p>
            )}
          </aside>
        )}
      </div>
    </>
  )
}

export function SettingsPage() {
  const { member, shop, link, showPoster, saved } = useShop()
  if (member.role !== 'OWNER') return <Navigate to="/dashboard" replace />
  return (
    <ShopSettings
      key={shop.slug}
      create={false}
      intake={member.intake}
      shop={shop}
      link={link}
      poster={showPoster}
      saved={saved}
    />
  )
}
