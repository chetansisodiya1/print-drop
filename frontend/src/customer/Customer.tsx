import { Link, useParams } from 'react-router'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Files,
  FolderOpen,
  Link2,
  RefreshCw,
  ShieldCheck,
  WalletMinimal,
} from 'lucide-react'
import { api } from '../api'
import { RequestError } from '../api/types'
import { useResource } from '../api/useResource'
import folder from '../assets/folder.webp'
import printer from '../assets/printer.webp'
import { Alert, Busy, Problem, Title } from '../components/common'
import { plural, shopPath, uploadsUnavailable, type PublicShop } from '../model'
import { OrderForm } from './OrderForm'
import { Address, CustomerHeader } from './CustomerHeader'

function PrintPattern() {
  return (
    <svg
      className="print-pattern"
      viewBox="0 0 350 240"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      {Array.from({ length: 34 }, (_, i) => (
        <path
          key={i}
          d={`M${-93 + i * 7} 268 C${100 + i * 8} ${240 - i * 4} ${33 + i * 6} ${75 - i * 5} ${325 + i * 4} ${91 - i * 6}`}
        />
      ))}
    </svg>
  )
}

function Services({ shop }: { shop: PublicShop }) {
  const path = shopPath(shop.slug)
  return (
    <>
      <div className="shop-services">
        <article className="print-entry">
          <PrintPattern />
          <img
            className="machine"
            src={printer}
            width="800"
            height="800"
            alt=""
            fetchPriority="high"
          />
          <h2>
            <Link to={path + '/order'} aria-describedby="print-formats">
              Print
              <br />
              documents
            </Link>
          </h2>
          <p id="print-formats">PDF, JPG or PNG</p>
          <span className="service-action" aria-hidden="true">
            Add files <ArrowUpRight size={18} />
          </span>
        </article>
        <article className="form-entry">
          <img className="portfolio" src={folder} width="800" height="800" alt="" />
          <h2>Online forms</h2>
          <p id="form-types">Vacancies &amp; scholarships</p>
          <Link
            className="service-action"
            to={path + '/forms'}
            aria-label="Find a form · Online Form Filling"
            aria-describedby="form-types"
          >
            Find a form <ArrowRight size={17} />
          </Link>
        </article>
      </div>
      <div className="shop-benefits">
        <div className="wide-only">
          <span>
            <Files size={22} />
          </span>
          <div>
            <b>Up to {plural(shop.maxFiles, 'file')}</b>
            <p>{shop.maxFileMB} MB per file</p>
          </div>
        </div>
        <div>
          <span>
            <WalletMinimal size={22} />
          </span>
          <div>
            <b className="phone-only">UPI or cash</b>
            <b className="wide-only">Direct payment</b>
            <p className="phone-only">Pay directly at the shop</p>
            <p className="wide-only">Pay the shop by UPI or cash</p>
          </div>
        </div>
        <div>
          <span>
            <ShieldCheck size={22} />
          </span>
          <div>
            <b>Private files</b>
            <p className="phone-only">Expire 1 hr after pickup</p>
            <p className="wide-only">Print files expire 1 hour after pickup</p>
          </div>
        </div>
      </div>
    </>
  )
}

function Paused({
  shop,
  reload,
  pending,
}: {
  shop: PublicShop
  reload: () => void
  pending: boolean
}) {
  return (
    <div className="shop-paused">
      <section role="status">
        <img src={printer} width="165" height="165" alt="" />
        <h2>Print orders are paused</h2>
        <p>
          {shop.uploadsPaused
            ? uploadsUnavailable
            : 'Check again in a few minutes or ask at the counter.'}{' '}
          You can still browse available forms.
        </p>
        <button type="button" className="btn outline" onClick={reload} disabled={pending}>
          <RefreshCw size={17} className={pending ? 'spin' : ''} />
          Check again
        </button>
      </section>
      <div>
        <Link className="service-row" to={shopPath(shop.slug) + '/forms'}>
          <span className="well warm">
            <FolderOpen size={20} />
          </span>
          <span className="grow">
            <b>Online form filling</b>
            <small>Vacancies and scholarships</small>
          </span>
          <ChevronRight size={18} />
        </Link>
        <div className="notice">
          <Link2 size={17} />
          <span>Already sent a file? Use the private tracking link from your order.</span>
        </div>
      </div>
    </div>
  )
}

export function ShopPage({ order = false }: { order?: boolean }) {
  const { slug = '' } = useParams()
  const {
    value: shop,
    error,
    reload,
    pending,
  } = useResource('shop/' + slug, () => api.publicShop(slug), true)
  const unavailable = error instanceof RequestError && [404, 410].includes(error.status)
  if (unavailable)
    return (
      <Problem
        title="Shop not found"
        error={new Error('Scan the current QR code at the counter or ask the shop for a new link.')}
      >
        <Link to="/sign-in" className="btn outline">
          Shopkeeper sign in
        </Link>
      </Problem>
    )
  if (!shop)
    return error ? (
      <Problem title="Couldn’t open the shop" error={error} retry={reload} />
    ) : (
      <Busy>Opening the shop…</Busy>
    )
  if (order)
    return (
      <OrderForm
        key={shop.slug}
        shop={shop}
        reloadShop={reload}
        stale={!!error}
        refreshing={pending}
      />
    )
  const takingOrders = shop.open && !shop.uploadsPaused
  return (
    <div className="customer phone entry-page">
      <Title text={shop.name} />
      <CustomerHeader shop={shop} />
      {!!error && <Alert retry={reload}>The shop details could be out of date.</Alert>}
      <main className="shop-welcome">
        <div className="shop-identity">
          <h1>{shop.name}</h1>
          <div className="shop-place">
            <Address address={shop.address} />
            <span className={'shop-open' + (takingOrders ? '' : ' closed')}>
              <i aria-hidden="true" />
              {takingOrders ? 'Open now' : 'Orders paused'}
            </span>
          </div>
        </div>
        {takingOrders ? (
          <Services shop={shop} />
        ) : (
          <Paused shop={shop} reload={reload} pending={pending} />
        )}
      </main>
    </div>
  )
}
