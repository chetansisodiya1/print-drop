import { useState } from 'react'
import {
  ArrowLeft,
  ChartNoAxesCombined,
  ChevronRight,
  ExternalLink,
  History,
  ShieldCheck,
  Store,
  UsersRound,
} from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router'
import { type Member, type Page, type ShopRow, type Detail, useAdminData } from './api'
import {
  AccountId,
  Avatar,
  Badge,
  Heading,
  Refresh,
  Table,
  bytes,
  Confirm,
  Data,
  money,
  number,
  Results,
  SearchBar,
  ShopScope,
  Toggle,
  useList,
  when,
} from './shared'

function ShopState({ shop }: { shop: ShopRow }) {
  if (shop.suspended)
    return (
      <Badge dot tone="bad">
        Suspended
      </Badge>
    )
  if (shop.uploadsPaused)
    return (
      <Badge dot tone="warn">
        Uploads paused
      </Badge>
    )
  if (shop.quotaMB && shop.reservedBytes >= shop.quotaMB * 1048576)
    return (
      <Badge dot tone="warn">
        Storage full
      </Badge>
    )
  return shop.acceptingOrders ? (
    <Badge dot tone="good">
      Open
    </Badge>
  ) : (
    <Badge dot>Closed by shop</Badge>
  )
}

export function Shops() {
  const [params] = useSearchParams()
  const initial = params.get('filter') ?? ''
  const list = useList(
    ['open', 'closed', 'paused', 'suspended'].includes(initial) ? initial : 'all',
  )
  const data = useAdminData<Page<ShopRow>>('shops?' + list.params)
  return (
    <div className="ad-flow">
      <Heading title="Shops" description="Manage access, upload limits and shop availability.">
        {data.value && (
          <Badge tone="warm">
            <Store size={14} />
            {number(data.value.total)} {data.value.total === 1 ? 'shop' : 'shops'}
          </Badge>
        )}
      </Heading>
      <section className="ad-card ad-list">
        <SearchBar
          list={list}
          label="Search shop name, link or address"
          filters={[
            ['all', 'All'],
            ['open', 'Open'],
            ['closed', 'Closed'],
            ['paused', 'Paused'],
            ['suspended', 'Suspended'],
          ]}
        />
        <Data data={data}>
          {(page) => (
            <Results
              page={page}
              setPage={list.setPage}
              footer={<Refresh compact data={data} label="Refresh shops" />}
              unit="shop"
              empty={
                list.term || list.filter !== 'all'
                  ? 'No shops match these filters'
                  : 'No shops registered yet'
              }
            >
              <Table
                label="Shops"
                columns={['Shop', 'Address', 'Registered', 'Storage', 'Status', '']}
              >
                {page.items.map((shop) => {
                  const url = '/admin/shops/' + shop.id
                  return (
                    <tr key={shop.id}>
                      <td>
                        <Link className="ad-name ad-shop" to={url}>
                          <Avatar name={shop.name} />
                          <span>
                            <strong>{shop.name}</strong>
                            <small>/shop/{shop.slug}</small>
                          </span>
                        </Link>
                      </td>
                      <td data-label="Address">{shop.address || '—'}</td>
                      <td data-label="Registered">{shortDate(shop.createdAt)}</td>
                      <td data-label="Storage">
                        {bytes(shop.reservedBytes)}
                        {shop.quotaMB ? ' / ' + shop.quotaMB + ' MB' : ''}
                      </td>
                      <td data-label="Status">
                        <ShopState shop={shop} />
                      </td>
                      <td className="ad-cell-action">
                        <Link
                          to={url}
                          className="btn small outline"
                          aria-label={'Manage ' + shop.name}
                        >
                          Manage <ChevronRight size={15} />
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </Table>
            </Results>
          )}
        </Data>
      </section>
    </div>
  )
}

export function ShopDetails() {
  const { id } = useParams()
  const data = useAdminData<Detail>('shops/' + encodeURIComponent(id ?? ''))
  return (
    <div className="ad-flow">
      <Link className="ad-link ad-subtle" to="/admin/shops">
        <ArrowLeft size={16} />
        All shops
      </Link>
      <Data data={data}>
        {(detail) => {
          const shop = detail.shop
          return (
            <>
              <Heading title={shop.name}>
                <Link to={'/admin/activity?shop=' + shop.id} className="btn outline">
                  <ChartNoAxesCombined size={17} />
                  Shop report
                </Link>
              </Heading>
              <div className="ad-pair">
                <section className="ad-card ad-summary">
                  <div className="ad-between">
                    <div className="ad-name">
                      <Avatar name={shop.name} />
                      <div>
                        <h2>{shop.name}</h2>
                        <p>{shop.address}</p>
                      </div>
                    </div>
                    <ShopState shop={shop} />
                  </div>
                  <dl className="ad-facts">
                    <div>
                      <dt>Registered</dt>
                      <dd>{when(shop.createdAt)} IST</dd>
                    </div>
                    <div>
                      <dt>Public shop</dt>
                      <dd>
                        <Link
                          className="ad-link"
                          to={'/shop/' + shop.slug}
                          target="_blank"
                          rel="noreferrer"
                        >
                          /shop/{shop.slug} <ExternalLink size={14} />
                        </Link>
                      </dd>
                    </div>
                    <div>
                      <dt>Members</dt>
                      <dd>{number(detail.members)}</dd>
                    </div>
                    <div>
                      <dt>Print orders</dt>
                      <dd>{number(detail.prints)}</dd>
                    </div>
                    <div>
                      <dt>Form requests</dt>
                      <dd>{number(detail.applications)}</dd>
                    </div>
                    <div>
                      <dt>Received</dt>
                      <dd>{money(detail.collected)}</dd>
                    </div>
                  </dl>
                  <div className="ad-reserved">
                    <div className="ad-between">
                      <strong>Space reserved</strong>
                      <span>
                        {bytes(shop.reservedBytes)}
                        {shop.quotaMB ? ' of ' + number(shop.quotaMB) + ' MB' : ' · Shared budget'}
                      </span>
                    </div>
                    {shop.quotaMB && (
                      <progress
                        aria-label="Space reserved"
                        max={shop.quotaMB * 1048576}
                        value={Math.min(shop.reservedBytes, shop.quotaMB * 1048576)}
                      />
                    )}
                  </div>
                  <div>
                    <small>Owner account ID</small>
                    <AccountId value={detail.owner} />
                  </div>
                  <div className="ad-shop-links">
                    <Link to={'/admin/members?shop=' + shop.id} className="ad-link">
                      <UsersRound size={16} />
                      View members ({number(detail.members)})
                    </Link>
                    <Link to={'/admin/events?shop=' + shop.id} className="ad-link">
                      <History size={16} />
                      Shop history
                    </Link>
                  </div>
                </section>
                <ShopControls key={shop.id + '-' + shop.revision} shop={shop} />
              </div>
            </>
          )
        }}
      </Data>
    </div>
  )
}

function ShopControls({ shop }: { shop: ShopRow }) {
  const [suspended, setSuspended] = useState(shop.suspended)
  const [uploadsPaused, setPaused] = useState(shop.uploadsPaused)
  const [limit, setLimit] = useState(shop.quotaMB?.toString() ?? '')
  const [review, setReview] = useState(false)
  const quotaMB = limit ? Number(limit) : null
  const changed =
    suspended !== shop.suspended || uploadsPaused !== shop.uploadsPaused || quotaMB !== shop.quotaMB
  const danger = (suspended && !shop.suspended) || (uploadsPaused && !shop.uploadsPaused)
  return (
    <section className="ad-card ad-controls">
      <h2>Shop controls</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setReview(true)
        }}
      >
        <Toggle
          checked={suspended}
          change={setSuspended}
          label="Suspend shop"
          hint="Stop new requests and block the shop dashboard for its owner and staff."
        />
        <Toggle
          checked={uploadsPaused}
          change={setPaused}
          label="Pause uploads"
          hint="Block new files for this shop. Members can still process existing work while the shop is active."
        />
        <div className="ad-limit">
          <label className="ad-label">
            Storage limit (MB)
            <input
              type="number"
              className="field"
              min="1"
              max="9536"
              step="1"
              placeholder="Shared budget"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
          </label>
          <p>Leave blank to use the shared budget. A lower limit never deletes existing files.</p>
        </div>
        {quotaMB !== null && quotaMB * 1048576 <= shop.reservedBytes && (
          <p className="ad-warning">This limit leaves no space for new uploads.</p>
        )}
        <div className="ad-actions">
          <button disabled={!changed} className="btn primary full">
            <ShieldCheck size={17} />
            Review changes
          </button>
        </div>
      </form>
      {review && (
        <Confirm
          title="Update this shop?"
          action="Save changes"
          path={'shops/' + shop.id}
          close={() => setReview(false)}
          danger={danger}
          body={{ suspended, uploadsPaused, quotaMB, revision: shop.revision }}
        >
          <p>
            <strong>{shop.name}</strong> will be {suspended ? 'suspended' : 'active'}.{' '}
            {uploadsPaused
              ? 'Uploads will be paused.'
              : 'Uploads follow the shop and platform limits.'}{' '}
            {quotaMB ? 'Storage cap of ' + quotaMB + ' MB.' : 'Shared storage budget.'}
          </p>
        </Confirm>
      )}
    </section>
  )
}

export function Members() {
  const [params] = useSearchParams()
  const shop = params.get('shop')
  const list = useList()
  if (shop) list.params.set('shop', shop)
  const data = useAdminData<Page<Member>>('members?' + list.params)
  const [selected, setSelected] = useState<Member>()
  return (
    <div className="ad-flow">
      <ShopScope shop={shop}>View all shops’ members</ShopScope>
      <Heading title="Members" description="Review shop owners and staff access.">
        {data.value && (
          <Badge tone="warm">
            <UsersRound size={14} />
            {number(data.value.total)} {data.value.total === 1 ? 'member' : 'members'}
          </Badge>
        )}
      </Heading>
      <section className="ad-card ad-list">
        <SearchBar
          list={list}
          label="Search account ID or shop"
          filters={[
            ['all', 'All members'],
            ['owners', 'Owners'],
            ['staff', 'Staff'],
            ['blocked', 'Access paused'],
          ]}
        />
        <Data data={data}>
          {(page) => (
            <Results
              page={page}
              setPage={list.setPage}
              empty="No shop members found"
              unit="member"
              footer={<Refresh data={data} compact label="Refresh members" />}
            >
              <Table
                label="Shop members"
                columns={['Account ID', 'Shop', 'Role', 'Joined', 'Access', '']}
              >
                {page.items.map((member) => (
                  <tr className="ad-member" key={member.id}>
                    <td>
                      <AccountId value={member.accountId} />
                    </td>
                    <td data-label="Shop">
                      <Link className="ad-link" to={'/admin/shops/' + member.shopId}>
                        {member.shopName}
                      </Link>
                    </td>
                    <td data-label="Role">{member.role === 'OWNER' ? 'Owner' : 'Staff'}</td>
                    <td data-label="Joined">{shortDate(member.joinedAt)}</td>
                    <td data-label="Access">
                      <div className="ad-inline">
                        {member.suspended && (
                          <Badge dot tone="bad">
                            Shop suspended
                          </Badge>
                        )}
                        {member.blocked && (
                          <Badge dot tone="warn">
                            Access paused
                          </Badge>
                        )}
                        {!member.suspended && !member.blocked && (
                          <Badge dot tone="good">
                            Active
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="ad-cell-action">
                      <button className="btn outline small" onClick={() => setSelected(member)}>
                        {member.blocked ? 'Restore access' : 'Pause access'}
                      </button>
                    </td>
                  </tr>
                ))}
              </Table>
            </Results>
          )}
        </Data>
      </section>
      <p className="ad-help">
        PrintDrop identifies shop members by their Chetqn Auth account ID. Pausing access affects
        only their shop membership.
      </p>
      {selected && (
        <Confirm
          title={selected.blocked ? 'Restore shop access?' : 'Pause shop access?'}
          action={selected.blocked ? 'Restore access' : 'Pause access'}
          path={'members/' + selected.id}
          body={{ blocked: !selected.blocked }}
          close={() => setSelected(undefined)}
          danger={!selected.blocked}
        >
          <p>
            Change access to <strong>{selected.shopName}</strong> for this{' '}
            {selected.role.toLowerCase()}.
          </p>
          <AccountId value={selected.accountId} />
          {selected.suspended && <p>The shop itself will stay suspended.</p>}
        </Confirm>
      )}
    </div>
  )
}

function shortDate(date: string) {
  return new Date(date).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
}
