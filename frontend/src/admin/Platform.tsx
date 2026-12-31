import { useState } from 'react'
import { Link } from 'react-router'
import {
  Check,
  CirclePause,
  CirclePlay,
  CloudCheck,
  CloudOff,
  Database,
  RadioTower,
  ShieldCheck,
  Store,
} from 'lucide-react'
import { Select } from '../components/common'
import { plural, type StorageMeter, type StorageUsage } from '../model'
import type { Updates } from '../forms/model'
import { type Settings as Preferences, useAdminData } from './api'
import {
  Badge,
  bytes,
  Confirm,
  Data,
  Heading,
  IconTile,
  number,
  Refresh,
  SearchBar,
  Table,
  Toggle,
  useList,
  when,
} from './shared'

function Meter({
  label,
  hint,
  meter,
  format = number,
}: {
  label: string
  hint: string
  meter: StorageMeter
  format?: (n: number) => string
}) {
  return (
    <div className="ad-meter">
      <div className="ad-between">
        <strong>{label}</strong>
        <span>
          {format(meter.used ?? 0)} / {format(meter.limit)}
        </span>
      </div>
      <div className="ad-meter-line">
        <progress
          className={meter.percent >= 80 ? 'ad-high' : meter.percent >= 60 ? 'ad-warn' : ''}
          aria-label={label}
          value={Math.min(meter.used ?? 0, meter.limit)}
          max={meter.limit}
        />
        <b>{meter.percent}%</b>
      </div>
      <small>{hint}</small>
    </div>
  )
}

export function Storage() {
  const data = useAdminData<StorageUsage & { maintenance: boolean }>('storage', 30000)
  const [pending, setPending] = useState<boolean>()
  return (
    <Data data={data}>
      {(s) => (
        <div className="ad-flow">
          <Heading
            title="Storage"
            description="Shared capacity and monthly operations across all shops."
          >
            <Refresh data={data} label="Refresh storage" />
          </Heading>
          <div className="ad-pair">
            <section className="ad-card ad-controls">
              <div className="ad-between">
                <h2 className="ad-inline">
                  <Database size={18} />
                  {s.provider === 'R2'
                    ? 'Cloudflare R2'
                    : s.provider === 'LOCAL'
                      ? 'Local storage'
                      : 'S3 storage'}
                </h2>
              </div>
              <Meter
                label="Reserved storage"
                meter={s.bytes}
                format={bytes}
                hint="Includes unfinished uploads and files awaiting cleanup."
              />
              <Meter
                label="Class A requests"
                meter={s.classA}
                hint="Upload and write operations reserved this billing period."
              />
              <Meter
                label="Class B requests"
                meter={s.classB}
                hint="Document reads and verification checks reserved this billing period."
              />
              <p className="ad-help">
                Request counters reset {when(s.resetsAt)} IST. These are PrintDrop’s reservations.
                Check your provider for actual billing.
              </p>
            </section>
            <section className="ad-card ad-controls">
              <div className="ad-between">
                <h2>Platform uploads</h2>
                <Badge dot tone={s.uploadsPaused ? 'warn' : 'good'}>
                  {s.uploadsPaused ? 'Paused' : 'Within budget'}
                </Badge>
              </div>
              <div className="ad-name">
                <IconTile
                  size="large"
                  tone={s.uploadsPaused ? 'warn' : 'good'}
                  icon={s.uploadsPaused ? CloudOff : CloudCheck}
                />
                <div>
                  <strong>{s.uploadsPaused ? 'Uploads paused' : 'Accepting new uploads'}</strong>
                  <small>Automatic storage limits stay active.</small>
                </div>
              </div>
              <dl className="ad-facts">
                <div>
                  <dt>Storage provider</dt>
                  <dd>{s.provider}</dd>
                </div>
                <div>
                  <dt>Access to existing files</dt>
                  <dd>{s.readsPaused ? 'Paused' : 'Available'}</dd>
                </div>
              </dl>
              <p>
                New uploads pause at 80% of any budget. Document reads pause at 90% of Class B.
                Cleanup continues.
              </p>
              {s.readsPaused && (
                <p className="ad-warning">
                  Document reads are paused until the request budget resets.
                </p>
              )}
              {s.maintenance && (
                <Link className="ad-warning" to="/admin/settings">
                  Maintenance is blocking uploads. Review platform settings.
                </Link>
              )}
              {s.configuredPause && (
                <p className="ad-warning">A server setting is also blocking uploads.</p>
              )}
              <p className="ad-warning">
                A manual pause affects all shops. Pause a single shop from its shop controls.
              </p>
              <div>
                <button className="btn outline full" onClick={() => setPending(!s.manualPause)}>
                  {s.manualPause ? (
                    <>
                      <CirclePlay size={17} />
                      Lift manual pause
                    </>
                  ) : (
                    <>
                      <CirclePause size={17} />
                      Pause all uploads
                    </>
                  )}
                </button>
              </div>
            </section>
          </div>
          <section className="ad-card ad-banner ad-between">
            <div className="ad-name">
              <IconTile icon={Store} />
              <div>
                <strong>Shop quotas</strong>
                <small>Adjust the storage limit for one shop.</small>
              </div>
            </div>
            <Link className="btn outline" to="/admin/shops">
              <Store size={16} />
              Go to shops
            </Link>
          </section>
          {pending !== undefined && (
            <Confirm
              title={pending ? 'Pause uploads for all shops?' : 'Lift the manual pause?'}
              action={pending ? 'Pause uploads' : 'Lift pause'}
              body={{ paused: pending }}
              path="storage"
              verify
              danger={pending}
              close={() => setPending(undefined)}
            >
              <p>
                {pending
                  ? 'New uploads and pending submissions will be blocked for every shop. Existing files keep their cleanup schedule.'
                  : 'Budget limits, maintenance, shop rules and server restrictions still apply.'}
              </p>
            </Confirm>
          )}
        </div>
      )}
    </Data>
  )
}

const stopText = {
  PAYMENT: 'Payment required',
  ACCESS: 'Access restricted',
  TERMS: 'Terms changed',
  REDIRECT: 'Unexpected redirect',
}
export function Sources() {
  const data = useAdminData<Updates>('sources', 60000)
  const list = useList()
  const term = list.term.trim().toLowerCase()
  const sources =
    data.value?.sources.filter(
      (source) =>
        source.label.toLowerCase().includes(term) &&
        (list.filter === 'all' ||
          (list.filter === 'review' ? source.leadsOnly : !source.leadsOnly)),
    ) ?? []
  return (
    <div className="ad-flow">
      <Heading title="Form sources" description="Vacancy and scholarship updates · India time">
        <Refresh data={data} label="Refresh status" />
      </Heading>
      <Data data={data}>
        {(s) => (
          <>
            {!s.enabled && (
              <p className="ad-warning">Automatic updates are disabled on this server.</p>
            )}
            <section className="ad-card ad-list">
              <SearchBar
                label="Search sources"
                list={list}
                filters={[
                  ['all', 'All'],
                  ['public', 'Public listings'],
                  ['review', 'For shop review'],
                ]}
              />
              {sources.length > 0 ? (
                <Table
                  label="Form sources"
                  columns={['Source', 'Type', 'Last check', 'Next check', 'Status']}
                >
                  {sources.map((source) => (
                    <tr key={source.label} className="ad-source">
                      <td>
                        <div className="ad-name">
                          <IconTile icon={RadioTower} />
                          <strong>{source.label}</strong>
                        </div>
                      </td>
                      <td data-label="Type">
                        {source.leadsOnly ? 'For shop review' : 'Public listings'}
                      </td>
                      <td data-label="Last check">{when(source.checkedAt)}</td>
                      <td data-label="Next check">
                        {s.enabled && !source.stopped
                          ? source.nextCheck
                            ? when(source.nextCheck)
                            : 'Pending'
                          : '—'}
                      </td>
                      <td data-label="Status">
                        {source.stopped ? (
                          <Badge dot tone="bad">
                            {stopText[source.stopped]}
                          </Badge>
                        ) : !s.enabled ? (
                          <Badge dot>Off</Badge>
                        ) : source.stale ? (
                          <Badge dot tone="warn">
                            Retrying
                          </Badge>
                        ) : source.checkedAt ? (
                          <Badge dot tone="good">
                            Up to date
                          </Badge>
                        ) : (
                          <Badge dot>Waiting</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <div className="ad-empty" role="status">
                  No matching sources
                </div>
              )}
              <div className="ad-pagination">
                <small>
                  {sources.length} of {s.sources.length} sources
                </small>
              </div>
            </section>
            <p className="ad-help">
              PrintDrop automatically stops sources that request payment, restrict access, change
              terms or redirect unexpectedly. Stopped sources require a separate review.
            </p>
          </>
        )}
      </Data>
    </div>
  )
}

function PlatformForm({ current }: { current: Preferences }) {
  const [registrationEnabled, setRegistration] = useState(current.registrationEnabled)
  const [maintenance, setMaintenance] = useState(current.maintenance)
  const [maxFiles, setFiles] = useState(current.maxFiles)
  const [maxFileMB, setMB] = useState(current.maxFileMB)
  const [review, setReview] = useState(false)
  const changed =
    maintenance !== current.maintenance ||
    registrationEnabled !== current.registrationEnabled ||
    maxFiles !== current.maxFiles ||
    maxFileMB !== current.maxFileMB
  return (
    <div className="ad-flow">
      <Heading title="Settings" description="These platform settings apply to all shops." />
      <div className="ad-pair">
        <section className="ad-card ad-controls">
          <h2>Platform availability</h2>
          <div>
            <Toggle
              checked={registrationEnabled}
              change={setRegistration}
              label="Allow new shops"
              hint="Let signed-in accounts create a shop. Existing shops keep their membership."
            />
            <Toggle
              checked={maintenance}
              change={setMaintenance}
              label="Maintenance mode"
              hint="Pause new shop registrations, file uploads and new orders for all shops. Sign-in, existing queues, tracking and admin access stay available."
            />
          </div>
          <p className={maintenance ? 'ad-warning' : 'ad-note'}>
            Maintenance takes priority over registration and shop preferences.
          </p>
        </section>
        <section className="ad-card ad-controls">
          <h2>Upload limits</h2>
          <div className="ad-upload-limits">
            <label className="ad-label">
              Files per print order
              <Select
                label="Files per print order"
                value={String(maxFiles)}
                options={[1, 2, 3, 4, 5].map((n) => [String(n), String(n)])}
                change={(v) => setFiles(Number(v))}
              />
            </label>
            <label className="ad-label">
              Size per file
              <Select
                label="Size per file"
                value={String(maxFileMB)}
                options={Array.from({ length: 20 }, (_, i) => [String(i + 1), i + 1 + ' MB'])}
                change={(v) => setMB(Number(v))}
              />
            </label>
          </div>
          <p className="ad-help">
            The size limit covers print files, forms, scans and other uploads. Lower shop limits
            still apply. Pending uploads must meet the new limits. Existing orders keep their files.
          </p>
          <Link to="/admin/storage" className="ad-link">
            <Database size={16} />
            Check storage
          </Link>
        </section>
      </div>
      <div className="ad-card ad-between ad-banner">
        <div className="ad-name">
          <IconTile icon={ShieldCheck} />
          <div>
            <strong>Review changes before applying</strong>
            <small>Administrative changes appear in the activity log.</small>
          </div>
        </div>
        <button disabled={!changed} className="btn primary" onClick={() => setReview(true)}>
          <Check size={16} />
          Review changes
        </button>
      </div>
      {review && (
        <Confirm
          title="Update platform settings?"
          action="Save settings"
          path="settings"
          verify
          danger={maintenance || !registrationEnabled}
          body={{
            registrationEnabled,
            maintenance,
            maxFiles,
            maxFileMB,
            revision: current.revision,
          }}
          close={() => setReview(false)}
        >
          <p>
            Maintenance will be {maintenance ? 'on' : 'off'}. New shops{' '}
            {maintenance || !registrationEnabled ? 'won’t be able to register.' : 'can register.'}
          </p>
          <p>
            Up to {plural(maxFiles, 'file')} per print order, {maxFileMB} MB per file.
          </p>
        </Confirm>
      )}
    </div>
  )
}

export function Settings() {
  const data = useAdminData<Preferences>('settings')
  return <Data data={data}>{(s) => <PlatformForm key={s.revision} current={s} />}</Data>
}
