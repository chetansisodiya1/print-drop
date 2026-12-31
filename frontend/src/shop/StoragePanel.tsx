import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { AlertTriangle, HardDrive, RefreshCw } from 'lucide-react'
import { api, notifyChange } from '../api'
import { message } from '../api/types'
import { Alert, Copy, Dialog } from '../components/common'
import {
  clockTime,
  shortDate,
  type Availability,
  type StorageMeter,
  type StorageUsage,
} from '../model'
import { useShop } from './context'

const resources = [
  ['bytes', 'Reserved storage'],
  ['classA', 'Class A · uploads'],
  ['classB', 'Class B · reads'],
] as const

export function StorageBanner({ data }: { data: Availability | StorageUsage }) {
  const here = useLocation()
  const settings = here.pathname === '/dashboard/settings' && here.hash === '#storage'
  const usage = 'bytes' in data ? data : null
  const warnings = usage
    ? resources
        .filter(([key]) => usage[key].percent >= 60)
        .map(([key, name]) => name + ' ' + usage[key].percent + '%')
    : []
  if (!data.uploadsPaused && !warnings.length) return null
  return (
    <div
      className={'notice storage-warning' + (data.uploadsPaused ? ' bad' : '')}
      role={data.uploadsPaused ? 'alert' : 'status'}
    >
      <AlertTriangle size={18} />
      <div className="grow">
        <strong>
          {data.readsPaused
            ? 'Uploads and printing are paused.'
            : data.uploadsPaused
              ? 'New uploads are paused.'
              : 'Storage usage is rising.'}
        </strong>{' '}
        {warnings.length > 0 && <span>{warnings.join(' · ')}. </span>}
        {data.readsPaused
          ? 'Order tracking and file cleanup continue.'
          : data.uploadsPaused
            ? 'You can still print existing orders.'
            : 'New uploads pause at 80%.'}
        {usage && !settings && (
          <>
            {' '}
            <Link className="textlink" to="/dashboard/settings#storage">
              View usage
            </Link>
          </>
        )}
      </div>
    </div>
  )
}

export function storageAmount(n: number, storage = true) {
  if (!storage) return n.toLocaleString('en-IN')
  const unit = n >= 1e9 ? 3 : n >= 1e6 ? 2 : n >= 1e3 ? 1 : 0
  return +(n / 1000 ** unit).toFixed(2) + ' ' + ['B', 'KB', 'MB', 'GB'][unit]
}

function Meter({ meter, name, storage }: { meter: StorageMeter; name: string; storage: boolean }) {
  const { percent, used, limit } = meter
  return (
    <div className="storage-meter">
      <div className="between">
        <strong>{name}</strong>
        <b>{percent}%</b>
      </div>
      <progress
        aria-label={name}
        max={100}
        value={Math.min(percent, 100)}
        className={percent >= 80 ? 'stop' : percent >= 60 ? 'warn' : ''}
      />
      <small>
        {used === undefined ? 'Budget of ' : storageAmount(used, storage) + ' of '}
        {storageAmount(limit, storage)}
      </small>
    </div>
  )
}

export function StoragePanel() {
  const { storage } = useShop()
  const [confirm, setConfirm] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const data = storage.value && 'bytes' in storage.value ? storage.value : null
  async function apply(paused: boolean) {
    if (busy) return
    setBusy(true)
    try {
      storage.set(await api.pauseStorage(paused))
      setConfirm(null)
      notifyChange()
    } catch (error) {
      setIssue(message(error))
      void storage.reload()
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="box storage-panel" id="storage" aria-label="Storage usage">
      <div className="between">
        <h2>Storage usage</h2>
        <button
          type="button"
          className="iconbtn"
          aria-label="Refresh storage usage"
          onClick={storage.reload}
          disabled={storage.pending}
        >
          <RefreshCw size={16} className={storage.pending ? 'spin' : ''} />
        </button>
      </div>
      {!!storage.error && (
        <Alert retry={storage.reload}>
          Couldn’t update storage usage. Figures may be out of date.
        </Alert>
      )}
      {!data && !storage.error && <p>Checking usage…</p>}
      {data && (
        <>
          <div className="hint">
            <HardDrive size={16} />
            {data.provider === 'R2'
              ? 'Cloudflare R2 · PrintDrop estimates only'
              : data.provider === 'LOCAL'
                ? 'Local storage · No R2 charges'
                : 'Private S3 storage'}
          </div>
          {resources.map(([key, name]) => (
            <Meter key={key} name={name} meter={data[key]} storage={key === 'bytes'} />
          ))}
          <p>
            These budgets cover all PrintDrop shops. Storage includes unfinished uploads. Request
            counts reset on {shortDate(data.resetsAt)} at {clockTime(data.resetsAt)}.
          </p>
          <p>
            New uploads pause at 80% of any budget. Printing pauses at 90% of Class B. Cleanup
            continues.
          </p>
          {data.provider === 'R2' && (
            <p>
              Other apps on this account can use the same allowance. Check Cloudflare for billing
              totals.
            </p>
          )}
          {!data.canManage && (
            <Copy value={data.accountId} label="Chetqn account ID" className="textlink">
              Copy my Chetqn account ID
            </Copy>
          )}
          {data.configuredPause ? (
            <strong>Uploads are paused in server settings.</strong>
          ) : (
            data.canManage && (
              <button
                className="btn outline full"
                type="button"
                disabled={busy || !!storage.error}
                onClick={() => {
                  setConfirm(!data.manualPause)
                  setIssue('')
                }}
              >
                {data.manualPause ? 'Remove manual pause' : 'Pause all uploads'}
              </button>
            )
          )}
          {confirm !== null && data.canManage && (
            <Dialog
              title={confirm ? 'Pause uploads for all shops?' : 'Remove manual pause?'}
              busy={busy}
              close={() => setConfirm(null)}
            >
              <p>
                {confirm
                  ? 'Customers won’t be able to start or submit orders. Existing orders and file cleanup continue. Upload links already issued can work until they expire.'
                  : 'New orders resume only if all budgets are below 80% and the shop is taking orders.'}
              </p>
              {issue && <Alert>{issue}</Alert>}
              <div className="ask-btns">
                <button
                  type="button"
                  className="btn outline"
                  disabled={busy}
                  onClick={() => setConfirm(null)}
                >
                  Go back
                </button>
                <button
                  type="button"
                  className={confirm ? 'btn critical' : 'btn primary'}
                  disabled={busy}
                  onClick={() => void apply(confirm)}
                >
                  {confirm ? 'Pause all uploads' : 'Remove manual pause'}
                </button>
              </div>
            </Dialog>
          )}
        </>
      )}
    </section>
  )
}
