import { useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  ClipboardList,
  Clock3,
  Copy as CopyIcon,
  FileCheck2,
  FileWarning,
  Link2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { Link, useParams } from 'react-router'
import { request } from '../api/http'
import { message, RequestError } from '../api/types'
import { useResource } from '../api/useResource'
import { Alert, Busy, Copy, Title } from '../components/common'
import { clockTime, plural, shopPath } from '../model'
import { PaymentPanel, PrivateFile } from '../payments/PaymentPanel'
import { useQueueCount, useShop } from '../shop/context'
import { QueueSearch } from '../shop/QueueSearch'
import { AnswerList } from './Applicant'
import { ApplicationActions } from './ApplicationActions'
import { ReceivedFiles } from './ReceivedFiles'
import { apiQueue, queuePath, dateTime, isClosed, statuses, type Summary, type View } from './model'
import {
  CustomerShell,
  Deadline,
  FeeBreakdown,
  FormsBar,
  OfficialLinks,
  StatusBadge,
  useNow,
} from './shared'

function matches(row: Summary, text: string) {
  const haystack = [
    row.applicant,
    row.code,
    row.code.replace('-', ''),
    row.form,
    row.post,
    statuses[row.status],
  ]
    .join(' ')
    .toLowerCase()
  return text
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word))
}

export function ApplicationsPage() {
  const list = useResource(apiQueue, () => request<Summary[]>(apiQueue), true)
  useQueueCount('forms', list.value?.filter((a) => !isClosed(a.status)).length)
  const now = useNow()
  const [q, set] = useState('')
  const { member } = useShop()
  const [view, choose] = useState('All')
  if (list.error instanceof RequestError && [401, 403].includes(list.error.status))
    return <Alert retry={list.reload}>{message(list.error)}</Alert>
  const matchesQuery = list.value?.filter((a) => matches(a, q))
  const counts = new Map<string, number>()
  const open = matchesQuery?.filter((a) => !isClosed(a.status)).length ?? 0
  counts.set('All', matchesQuery?.length ?? 0)
  counts.set('Active', open)
  counts.set('Closed', (matchesQuery?.length ?? 0) - open)
  const entries = matchesQuery?.filter(
    (a) => view === 'All' || (view === 'Closed') === isClosed(a.status),
  )
  return (
    <div className="requests">
      <Title text="Form requests" />
      <div className="desk-title">
        <div>
          <h1>Form requests</h1>
          <p>Check documents, collect approval and record portal submission.</p>
        </div>
        <div className="row">
          {member.role === 'OWNER' && (
            <Link className="btn outline" to="/dashboard/catalogue">
              <BookOpen size={17} />
              Manage catalogue
            </Link>
          )}
          <button
            type="button"
            className="iconbtn outline square"
            aria-label="Refresh applications"
            title="Refresh applications"
            disabled={list.pending}
            onClick={list.reload}
          >
            <RefreshCw size={16} className={list.pending ? 'spin' : ''} />
          </button>
        </div>
      </div>
      {!!list.error && <Alert retry={list.reload}>{message(list.error)}</Alert>}
      <section className="desk-table">
        <div className="desk-toolbar">
          <QueueSearch value={q} onChange={set} applications />
          <div className="seg" role="group" aria-label="Request status">
            {Array.from(counts).map(([label, n]) => (
              <button
                key={label}
                type="button"
                aria-pressed={label === view}
                className={label === view ? 'chosen' : ''}
                onClick={() => choose(label)}
              >
                {label} <b>{n}</b>
              </button>
            ))}
          </div>
        </div>
        {!entries && !list.error && <Busy>Loading applications…</Busy>}
        {entries?.length === 0 && (
          <div className="noorders form-empty" role="status">
            <span className="well">
              <ClipboardList size={25} />
            </span>
            <h2>{q || view !== 'All' ? 'No matching applications' : 'No applications yet'}</h2>
            {q || view !== 'All' ? (
              <button
                className="textlink"
                onClick={() => {
                  set('')
                  choose('All')
                }}
              >
                Clear search
              </button>
            ) : (
              <p>Requests sent from your shop link will appear here.</p>
            )}
          </div>
        )}
        {!!entries?.length && (
          <>
            <div className="request-head" aria-hidden="true">
              <span>Request</span>
              <span>Form or post</span>
              <span>Deadline</span>
              <span>Status</span>
              <span>Updated</span>
            </div>
            <ul className="applications-list" aria-label="Requests">
              {entries.map((a) => (
                <li key={a.id}>
                  <Link to={queuePath + '/' + a.id}>
                    <span className="jobcode">{a.code}</span>
                    <div className="application-name">
                      <h3>{a.post || a.form}</h3>
                      <small>
                        {a.post && a.form + ' · '}
                        {a.applicant && a.applicant + ' · '}
                        {plural(a.documents, 'file')}
                      </small>
                    </div>
                    <div className="application-deadline">
                      {a.deadline ? (
                        <Deadline now={now} at={a.deadline} compact done={isClosed(a.status)} />
                      ) : (
                        '—'
                      )}
                    </div>
                    <StatusBadge status={a.status} />
                    <time dateTime={a.changedAt}>{dateTime(a.changedAt)}</time>
                    <ChevronRight size={17} />
                  </Link>
                </li>
              ))}
            </ul>
            <footer className="desk-foot">
              {plural(entries.length, 'request')}
              <span>India time</span>
            </footer>
          </>
        )}
      </section>
    </div>
  )
}

export function ApplicationTracker() {
  const { token = '' } = useParams()
  return <Application key={token} token={token} />
}
export function ApplicationDetail() {
  const { id = '' } = useParams()
  const { member } = useShop()
  return <Application key={id} id={id} owner={member.role === 'OWNER'} />
}
const nextStep: Record<View['status'], string> = {
  NEW: 'The shop received your request. Keep this link to follow its progress.',
  CHECKING: 'The shop is checking your documents.',
  NEEDS_DOCUMENT: 'The shop needs a replacement. Check the message below.',
  PREPARED: 'The shop is preparing your request for review.',
  REVIEW: 'Check the fees and confirm the final details with the shop before you approve.',
  APPROVED: 'You approved the request. The shop still needs to submit it on the official portal.',
  SUBMITTED: 'The shop recorded portal submission. Your acknowledgement is next.',
  COMPLETED: 'The shop has finished your request. Check the official portal for the result.',
  EXPIRED: 'The request expired after 7 days without an update.',
  CANCELLED: 'This request was cancelled.',
  REJECTED: 'The shop declined this request.',
}

function RequestProgress({ record }: { record: View }) {
  const stages = [
    ['Request received', 'NEW'],
    ['Checking documents', 'CHECKING', 'NEEDS_DOCUMENT', 'PREPARED'],
    ['Your approval', 'REVIEW', 'APPROVED'],
    ['Portal submission', 'SUBMITTED'],
    ['Completed', 'COMPLETED'],
  ]
  const active = stages.findIndex(([, ...statuses]) => statuses.includes(record.status))
  if (active < 0) return null
  return (
    <ol className="request-progress" aria-label="Application progress">
      {stages.map(([label, ...statuses], i) => {
        const latest = record.events.filter((event) => statuses.includes(event.status)).at(-1)
        return (
          <li
            key={label}
            aria-current={i === active ? 'step' : undefined}
            className={i <= active ? 'reached' : ''}
          >
            <span>{i <= active && <Check size={13} />}</span>
            <b>{label}</b>
            {latest && (
              <time title={dateTime(latest.at)} dateTime={latest.at}>
                {clockTime(latest.at)}
              </time>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function Application({ id, token, owner }: { id?: string; token?: string; owner?: boolean }) {
  const path = id
    ? apiQueue + '/' + encodeURIComponent(id)
    : '/public/applications/' + encodeURIComponent(token!)
  const { value: v, error, reload, set } = useResource(path, () => request<View>(path), true)
  const now = useNow()
  if (!v || (error instanceof RequestError && [401, 403, 404, 410].includes(error.status)))
    return error ? <Alert retry={reload}>{message(error)}</Alert> : <Busy>Loading request…</Busy>
  const d = v.cleanupAt && Date.parse(v.cleanupAt) <= now ? null : v.details
  const active = !!d && !isClosed(v.status) && !error
  const fees = (
    <FeeBreakdown
      fees={v.fees}
      total={v.payable}
      unknown={v.form.portalFee == null && ['NEW', 'CHECKING', 'NEEDS_DOCUMENT'].includes(v.status)}
    />
  )
  const payment = v.payment && (
    <PaymentPanel
      kind="application"
      payment={v.payment}
      code={v.code}
      shopName={v.shop.name}
      id={id}
      owner={owner}
      token={token}
      reload={reload}
    />
  )
  const actions = active && (
    <ApplicationActions key={v.changedAt} v={v} path={path} staff={!!id} update={set} />
  )
  const replacing = v.status === 'NEEDS_DOCUMENT'
  const done = v.status === 'COMPLETED'
  const review = v.status === 'REVIEW'
  const content = (
    <article className="application-detail">
      <Title text={v.form.name + ' · ' + v.code} />
      {id ? (
        <Link className="textlink form-back" to={queuePath}>
          <ArrowLeft size={16} /> Form requests
        </Link>
      ) : (
        <>
          <FormsBar
            title={review ? 'Review application' : 'Track application'}
            back="Back to shop"
            to={shopPath(v.shop.slug)}
          >
            <button className="iconbtn" type="button" aria-label="Refresh request" onClick={reload}>
              <RefreshCw size={17} />
            </button>
          </FormsBar>
          <div
            className={
              'request-status ' + (done ? 'done' : replacing || isClosed(v.status) ? 'warning' : '')
            }
          >
            <div className="between">
              <span className="form-symbol">
                {replacing ? <FileWarning size={21} /> : <FileCheck2 size={21} />}
              </span>
              <span className="jobcode">{v.code}</span>
            </div>
            <StatusBadge status={v.status} />
            <p>{nextStep[v.status]}</p>
          </div>
        </>
      )}
      <div className="application-body">
        <div className="request-documents">
          <header className="listing-info">
            {id && (
              <div className="between">
                <span className="jobcode">{v.code}</span>
                <StatusBadge status={v.status} />
              </div>
            )}
            <h1>
              {v.form.name}
              {v.form.post && ' · ' + v.form.post}
            </h1>
            <small>
              {v.form.department}
              {v.form.noticeNumber && ' · ' + v.form.noticeNumber}
            </small>
            <Deadline at={v.form.closesAt} now={now} done={isClosed(v.status)} />
            <OfficialLinks form={v.form} />
          </header>
          {!!error && <Alert retry={reload}>{message(error)}</Alert>}
          {!id && !replacing && !review && !done && <RequestProgress record={v} />}
          {d ? (
            <>
              <ReceivedFiles key={v.changedAt} v={v} path={path} staff={!!id} />
              {d.message && (
                <div className="request-message">
                  <small>Message from the shop</small>
                  <p className="fa-preserve">{d.message}</p>
                </div>
              )}
              {d.reference && (
                <div className="between reference">
                  <div className="grow">
                    <b>Official reference</b>
                    <p>{d.reference}</p>
                  </div>
                  <Copy className="iconbtn" label="Official reference" value={d.reference}>
                    <CopyIcon size={16} />
                  </Copy>
                </div>
              )}
              {v.acknowledgement && (
                <PrivateFile
                  path={path + '/acknowledgement'}
                  label="Open acknowledgement"
                  printable
                />
              )}
              {d.applicant && (
                <details className="request-more">
                  <summary>Earlier applicant details</summary>
                  <AnswerList form={v.form} value={d} original={d} copy={!!id} />
                  {d.notes && <p>{d.notes}</p>}
                </details>
              )}
            </>
          ) : (
            <p>Private documents have expired.</p>
          )}
        </div>
        <div className="request-management">
          {id ? (
            <details className="request-more manage-request">
              <summary>{active ? 'Manage request' : 'Fees and payment'}</summary>
              <div className="pd-stack">
                {v.status !== 'CHECKING' && fees}
                {actions}
                {active && (
                  <div className="panel-tip">
                    <ShieldCheck size={16} />
                    The applicant enters their own OTP, password and CAPTCHA on the official portal.
                  </div>
                )}
                {payment}
              </div>
            </details>
          ) : (
            <>
              {review && (
                <>
                  {fees}
                  <div className="panel-tip">
                    <ShieldCheck size={16} />
                    Enter your own OTP, password and CAPTCHA on the official portal.
                  </div>
                </>
              )}
              {actions}
              {payment}
            </>
          )}
          <details className="request-more">
            <summary>Request history · {plural(v.events.length, 'update')}</summary>
            <div className="pd-stack">
              {!id && v.status !== 'REVIEW' && fees}
              <p>{v.form.instructions}</p>
              {v.events.map((e) => (
                <div className="between" key={e.at}>
                  <span>{statuses[e.status]}</span>
                  <small>{dateTime(e.at)}</small>
                </div>
              ))}
            </div>
          </details>
          {d && v.cleanupAt && (
            <div className="panel-tip">
              <Clock3 size={16} />
              Private files expire {dateTime(v.cleanupAt)}
            </div>
          )}
          {!id && !isClosed(v.status) && (
            <Copy className="btn outline full" value={location.href} label="private tracking link">
              <Link2 size={17} /> Copy private tracking link
            </Copy>
          )}
        </div>
      </div>
    </article>
  )
  return id ? content : <CustomerShell shop={v.shop}>{content}</CustomerShell>
}
