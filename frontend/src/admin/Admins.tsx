import { useState } from 'react'
import { History, ListChecks, ShieldCheck, UserPlus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { Alert, Dialog } from '../components/common'
import { message } from '../api/types'
import { checkAccount, useAdminData, type Admin, type Page, type EventRow } from './api'
import {
  AccountId,
  Avatar,
  Heading,
  IconTile,
  Refresh,
  Table,
  Badge,
  Confirm,
  Data,
  Results,
  SearchBar,
  ShopScope,
  useList,
  when,
  words,
} from './shared'

function Identify({ select, close }: { select: (admin: Admin) => void; close: () => void }) {
  const [id, setId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Dialog title="Add an admin" className="ad-dialog" close={close} busy={busy}>
      <form
        className="ad-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError('')
          try {
            const person = await checkAccount(id)
            if (person.adminSince) setError('This account is already an admin.')
            else select(person)
          } catch (err) {
            setError(message(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <p>
          Ask them to sign in at <strong>/admin</strong>, set up PrintDrop 2FA and share only their
          account ID.
        </p>
        <label className="ad-label">
          Account ID
          <input
            className="field"
            placeholder="Paste the 36-character ID"
            required
            minLength={36}
            maxLength={36}
            autoComplete="off"
            value={id}
            onChange={(e) => setId(e.target.value.trim().toLowerCase())}
          />
        </label>
        {error && <Alert>{error}</Alert>}
        <button className="btn primary" disabled={busy || id.length !== 36}>
          {busy ? 'Checking…' : 'Check account'}
        </button>
      </form>
    </Dialog>
  )
}

export function Admins({ accountId }: { accountId: string }) {
  const list = useList()
  const data = useAdminData<Page<Admin>>('admins?' + list.params)
  const [adding, setAdding] = useState(false)
  const [selected, setSelected] = useState<Admin>()
  return (
    <div className="ad-flow">
      <Heading title="Admins" description="Manage who can access all shops and platform settings.">
        <button className="btn primary" onClick={() => setAdding(true)}>
          <UserPlus size={17} />
          Add admin
        </button>
      </Heading>
      <section className="ad-card ad-list">
        <SearchBar list={list} label="Search admin name or ID">
          <Refresh data={data} compact label="Refresh admins" />
        </SearchBar>
        <Data data={data}>
          {(page) => (
            <Results
              page={page}
              setPage={list.setPage}
              empty="No admins match your search"
              unit="platform admin"
              footer={
                <Link to="/admin/events" className="ad-link">
                  <ListChecks size={16} /> View activity log
                </Link>
              }
            >
              <Table
                label="Platform admins"
                columns={['Admin', 'Admin since', 'Last unlocked', 'Access', '']}
              >
                {page.items.map((person) => (
                  <tr className="ad-person" key={person.accountId}>
                    <td>
                      <div className="ad-name">
                        <Avatar name={person.name} />
                        <div>
                          <strong>{person.name}</strong>
                          <AccountId value={person.accountId} />
                        </div>
                      </div>
                    </td>
                    <td data-label="Admin since">{when(person.adminSince)}</td>
                    <td data-label="Last unlocked">{when(person.lastUnlockedAt)}</td>
                    <td data-label="Access">
                      <Badge tone="good" dot>
                        2FA on
                      </Badge>
                    </td>
                    <td className="ad-cell-action">
                      {accountId === person.accountId ? (
                        <Badge>You</Badge>
                      ) : (
                        <button
                          className="btn outline danger small"
                          onClick={() => setSelected(person)}
                        >
                          Remove admin
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            </Results>
          )}
        </Data>
      </section>
      <div className="ad-pair">
        <section className="ad-card ad-controls">
          <div className="ad-between">
            <h2>Two-factor verification</h2>
            <IconTile icon={ShieldCheck} tone="good" />
          </div>
          <p>
            Each admin unlocks the panel with an authenticator. The panel locks again after 15
            minutes.
          </p>
        </section>
        <section className="ad-card ad-controls">
          <div className="ad-between">
            <h2>Grant access</h2>
            <IconTile icon={UserPlus} />
          </div>
          <p>
            All admins have equal access. Only another admin can remove your role. Keep a second
            trusted admin for continuity.
          </p>
        </section>
      </div>
      {adding && (
        <Identify
          close={() => setAdding(false)}
          select={(person) => {
            setAdding(false)
            setSelected(person)
          }}
        />
      )}
      {selected && (
        <Confirm
          title={selected.adminSince ? 'Remove this admin?' : 'Grant full admin access?'}
          action={selected.adminSince ? 'Remove admin' : 'Grant access'}
          path="admins"
          danger={!!selected.adminSince}
          verify
          reason={false}
          body={{
            accountId: selected.accountId,
            grant: !selected.adminSince,
            version: selected.version,
          }}
          close={() => setSelected(undefined)}
        >
          <div>
            <strong>{selected.name}</strong>
            <AccountId value={selected.accountId} />
          </div>
          <p>
            {selected.adminSince
              ? 'All their admin sessions will stop working immediately. Shop membership stays the same.'
              : 'This person will be able to manage all shops, platform settings and other admins, including you. Verify the account ID before continuing.'}
          </p>
        </Confirm>
      )}
    </div>
  )
}

export function Events() {
  const [params] = useSearchParams()
  const shop = params.get('shop')
  const list = useList()
  if (shop) list.params.set('shop', shop)
  const data = useAdminData<Page<EventRow>>('events?' + list.params)
  return (
    <div className="ad-flow">
      <ShopScope shop={shop}>View all activity</ShopScope>
      <Heading title="Activity log" description="Changes to platform access, shops and settings.">
        <Refresh data={data} label="Refresh activity log" />
      </Heading>
      <section className="ad-card ad-list">
        <SearchBar list={list} label="Search actions, people or shops">
          <Badge>India time</Badge>
        </SearchBar>
        <Data data={data}>
          {(page) => (
            <Results page={page} setPage={list.setPage} empty="No matching activity" unit="event">
              <Table label="Activity log" columns={['Time', 'Admin', 'Action', 'Target']}>
                {page.items.map((row) => (
                  <tr key={row.id} className="ad-event">
                    <td>{when(row.at)}</td>
                    <td data-label="Admin">
                      <div>
                        {row.actorName}
                        {row.actor !== row.target && row.actor !== 'operator' && (
                          <small>{row.actor}</small>
                        )}
                      </div>
                    </td>
                    <td data-label="Action">
                      <div className="ad-name">
                        <IconTile icon={History} size="small" />
                        <div>
                          <strong>{words(row.action)}</strong>
                          {row.details && <small>{row.details}</small>}
                        </div>
                      </div>
                    </td>
                    <td data-label="Target">{row.target}</td>
                  </tr>
                ))}
              </Table>
            </Results>
          )}
        </Data>
      </section>
    </div>
  )
}
