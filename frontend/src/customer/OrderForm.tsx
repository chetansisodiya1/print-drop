import { Breakdown, Rates } from '../pricing/Bill'
import { estimate } from '../pricing/pricing'
import { money } from '../payments/PaymentPanel'
import { useEffect, useRef, useState, type DragEvent, type SetStateAction } from 'react'
import { useBlocker, useLocation, useNavigate, useSearchParams } from 'react-router'
import {
  ArrowRight,
  CircleAlert,
  Clock3,
  Files,
  Store,
  Send,
  LockKeyhole,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react'
import { api, notifyChange } from '../api'
import { message, RequestError } from '../api/types'
import { Alert, Dialog, Title, useFeedback } from '../components/common'
import {
  bytes,
  uploadsUnavailable,
  instructions,
  orderError,
  plural,
  printPlan,
  randomId,
  shopPath,
  trackingPath,
  type DraftFile,
  type PublicShop,
} from '../model'
import { CustomerHeader } from './CustomerHeader'
import { prepareFile } from './documents'
import { FileOptions } from './FileOptions'
import { DocumentPreview } from './DocumentPreview'
import printer from '../assets/printer.webp'
import { idle, Review, type UploadState } from './Review'

function revealFile(id: string) {
  requestAnimationFrame(() =>
    document.getElementById('file-' + id)?.scrollIntoView({ block: 'nearest' }),
  )
}

interface FormProps {
  shop: PublicShop
  reloadShop: () => void
  stale: boolean
  refreshing: boolean
}
export function OrderForm({ shop, reloadShop, stale, refreshing }: FormProps) {
  const [files, setFiles] = useState<DraftFile[]>([])
  const [expanded, setExpanded] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [preparing, setPreparing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [upload, setUpload] = useState<UploadState>(idle)
  const controller = useRef<AbortController | null>(null)
  const submitId = useRef('')
  const receipt = useRef('')
  const focusFile = useRef('')
  const feedback = useFeedback()
  const location = useLocation()
  const adding = useRef(false)
  const picker = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const [search, setSearch] = useSearchParams()
  const reviewing = search.get('step') === 'review' && files.length > 0 && !preparing
  const sending = upload.phase === 'uploading'
  const failed = upload.phase === 'failed'
  const title = reviewing
    ? sending
      ? 'Sending files…'
      : failed
        ? 'Upload paused'
        : 'Review order'
    : 'Print documents'
  const [urgent, setUrgent] = useState(false),
    [contact, setContact] = useState(''),
    [version, setVersion] = useState(shop.pricing.version)
  const { card } = shop.pricing
  const outdated = reviewing && version !== shop.pricing.version
  const changed =
    (urgent && card.urgentFee == null) ||
    files.some((f) => f.extras?.some((s) => !card.extras.some((x) => s === x.service)))
  const problem =
    orderError(files, shop) ||
    (outdated
      ? 'Rates changed. Go back and review the new prices.'
      : changed
        ? 'Services changed. Reset unavailable options.'
        : reviewing && contact && !/^[6-9][0-9]{9}$/.test(contact)
          ? 'Enter a valid 10-digit Indian mobile number.'
          : '')
  const takingOrders = shop.open && !shop.uploadsPaused
  const canAdd = takingOrders && files.length < shop.maxFiles && !preparing

  // A review step belongs to the current draft. Only a completed submission
  // may leave this page while its request is in flight.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (receipt.current === nextLocation.pathname) return false
    if (controller.current) return true
    return (files.length > 0 || preparing) && currentLocation.pathname !== nextLocation.pathname
  })
  useEffect(() => {
    if (blocker.state === 'blocked' && sending) {
      blocker.reset()
      feedback('Please wait for your order code before leaving.')
    }
  }, [blocker, sending, feedback])
  useEffect(() => {
    if (reviewing) window.scrollTo(0, 0)
    else if (focusFile.current) {
      revealFile(focusFile.current)
      focusFile.current = ''
    }
  }, [reviewing])

  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (!files.length && !preparing) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [files.length, preparing])
  useEffect(() => {
    if (search.has('step') && !files.length) setSearch({}, { replace: true })
  }, [search, files.length, setSearch])

  function replaceFiles(next: SetStateAction<DraftFile[]>) {
    submitId.current = ''
    setUpload(idle)
    setFiles(next)
  }
  function remove(id: string) {
    const rest = files.filter((f) => f.id !== id)
    replaceFiles(rest)
    setExpanded(rest[0]?.id || '')
    setErrors([])
  }
  function update(id: string, patch: Partial<DraftFile>) {
    replaceFiles((current) => current.map((f) => (f.id === id ? { ...f, ...patch } : f)))
  }
  async function add(selection: File[]) {
    if (adding.current || sending || !takingOrders || !selection.length) return
    if (reviewing) edit()
    adding.current = true
    setPreparing(true)
    setErrors([])
    const issues: string[] = []
    const accepted: DraftFile[] = []
    try {
      for (const file of selection) {
        if (files.length + accepted.length >= shop.maxFiles) {
          issues.push(
            `This shop accepts up to ${plural(shop.maxFiles, 'file')} per order. Remove a file to add another.`,
          )
          break
        }
        if (
          [...files, ...accepted].some(
            (f) =>
              f.name === file.name &&
              f.sizeBytes === file.size &&
              f.file.lastModified === file.lastModified,
          )
        ) {
          issues.push(`${file.name} is already here. Increase Copies for extra sets.`)
          continue
        }
        try {
          const draft = await prepareFile(file, shop)
          accepted.push(draft)
        } catch (e) {
          issues.push(`${file.name} — ${message(e)}`)
        }
      }
      if (accepted.length) {
        replaceFiles((current) => [...current, ...accepted])
        setExpanded(accepted[0].id)
        if (!issues.length) {
          if (files.length) revealFile(accepted[0].id)
          else window.scrollTo(0, 0)
        }
      }
    } catch (e) {
      issues.push(message(e))
    } finally {
      adding.current = false
      setPreparing(false)
      setErrors(issues)
      if (issues.length)
        requestAnimationFrame(() =>
          document.getElementById('file-errors')?.scrollIntoView({ block: 'nearest' }),
        )
    }
  }
  function dropped(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    if (!reviewing) void add([...event.dataTransfer.files])
  }
  function edit(id?: string) {
    if (sending) return
    if (id) {
      setExpanded(id)
      focusFile.current = id
    }
    setUpload(idle)
    if (location.state?.fromFiles) void navigate(-1)
    else setSearch({}, { replace: true })
  }
  function goReview() {
    if (problem || preparing || stale) return
    setErrors([])
    setUpload(idle)
    if (version !== shop.pricing.version) submitId.current = ''
    setVersion(shop.pricing.version)
    setSearch({ step: 'review' }, { state: { fromFiles: true } })
  }
  async function send() {
    if (controller.current || problem || stale || !reviewing || preparing || sending) return
    const abort = new AbortController()
    controller.current = abort
    submitId.current ||= randomId()
    setUpload((prev) => ({ phase: 'uploading', percent: failed ? prev.percent : {} }))
    try {
      const result = await api.submit({
        shop,
        files,
        options: {
          version,
          urgent,
          contact: contact || null,
          extras: Object.fromEntries(files.map((f) => [f.id, f.extras || []])),
        },
        requestId: submitId.current,
        signal: abort.signal,
        report: (id, pct) =>
          setUpload((prev) => ({ ...prev, percent: { ...prev.percent, [id]: pct } })),
      })
      if (!abort.signal.aborted) {
        receipt.current = trackingPath(result.trackingToken)
        notifyChange()
        await navigate(receipt.current, { replace: true })
      }
    } catch (e) {
      if (!abort.signal.aborted) {
        receipt.current = ''
        const expired = e instanceof RequestError && e.status === 410
        if (expired) submitId.current = ''
        if (e instanceof RequestError && [400, 409, 413, 429].includes(e.status)) reloadShop()
        setUpload((prev) => ({
          phase: 'failed',
          percent: expired ? {} : prev.percent,
          error: message(e),
        }))
      }
    } finally {
      controller.current = null
    }
  }

  const active = files.find((f) => f.id === expanded) ?? files[0]
  const quote = files.length && !problem ? estimate(files, card, urgent) : null
  const counts = files.reduce(
    (total, f) => {
      const plan = printPlan(instructions(f))
      return { pages: total.pages + (plan?.pages || 0), sheets: total.sheets + (plan?.sheets || 0) }
    },
    { pages: 0, sheets: 0 },
  )
  const step = reviewing ? 3 : active ? 2 : 1
  return (
    <div className={'customer phone order-form step-' + step}>
      <Title text={title} />
      <CustomerHeader
        title={reviewing ? title : active?.name || title}
        subtitle={!reviewing && active ? 'Print settings · ' + bytes(active.sizeBytes) : undefined}
        shop={shop}
        disabled={sending}
        back={() => (reviewing ? edit() : navigate(shopPath(shop.slug)))}
      />
      <main
        className={'create-layout ' + (dragging ? 'dragging' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          if (!reviewing && canAdd) setDragging(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={dropped}
      >
        <div className="introstep">
          <div className="between">
            <h1>
              <span className="wide-only">{title}</span>
              <span className="phone-only">
                {reviewing ? 'Check & send' : active ? 'Print options' : 'Files'}
              </span>
            </h1>
            <span className="stepno">
              {step === 2
                ? files.length + ' of ' + plural(shop.maxFiles, 'file')
                : 'Step ' + step + ' of 3'}
            </span>
          </div>
          <div aria-hidden="true" className="progress-steps">
            {[1, 2, 3].map((n) => (
              <i key={n} className={n <= step ? 'on' : ''} />
            ))}
          </div>
        </div>
        {stale && (
          <Alert retry={reloadShop}>
            We couldn’t refresh this shop’s options. Your files are still here. Reconnect before
            sending.
          </Alert>
        )}
        {!takingOrders && !sending && (
          <div className="notice paused-note" role="status">
            <Clock3 size={18} />
            <div>
              <h3>New orders are paused</h3>
              <p>
                {shop.uploadsPaused && uploadsUnavailable + ' '}
                {files.length
                  ? 'Your files and options will stay here while this page is open.'
                  : !shop.uploadsPaused &&
                    'Ask at the counter when the shop will take orders again.'}
              </p>
              <button className="textlink" type="button" onClick={reloadShop} disabled={refreshing}>
                <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
                Check again
              </button>
            </div>
          </div>
        )}
        <input
          hidden
          ref={picker}
          type="file"
          multiple={shop.maxFiles > 1}
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          aria-label="Choose print files"
          onChange={(e) => {
            const list = Array.from(e.currentTarget.files || [])
            e.currentTarget.value = ''
            if (list.length) void add(list)
          }}
        />
        {!reviewing && (
          <>
            {!!errors.length && (
              <div className="notice bad" role="alert" id="file-errors">
                <CircleAlert size={17} />
                <div className="grow">
                  {errors.map((text, i) => (
                    <div key={i}>{text}</div>
                  ))}
                </div>
                <button
                  type="button"
                  className="iconbtn"
                  onClick={() => setErrors([])}
                  aria-label="Dismiss file errors"
                >
                  <X size={16} />
                </button>
              </div>
            )}
            {preparing && (
              <p role="status" className="center checking">
                <LoaderCircle className="spin" size={16} />
                Checking your files…
              </p>
            )}
          </>
        )}
        <div className="print-layout">
          {reviewing ? (
            <section className="review">
              <Review files={files} edit={edit} upload={upload} />
              {canAdd && !sending && !failed && (
                <button
                  type="button"
                  className="more-files"
                  onClick={() => picker.current?.click()}
                >
                  <span>
                    <Plus size={19} />
                  </span>
                  <b>
                    Add another file{' '}
                    <small>
                      {files.length} of {plural(shop.maxFiles, 'file')}
                    </small>
                  </b>
                  <ArrowRight size={16} />
                </button>
              )}
            </section>
          ) : active ? (
            <DocumentPreview key={active.id} draft={active} />
          ) : (
            takingOrders && (
              <button
                type="button"
                className="dropzone"
                disabled={preparing}
                onClick={() => picker.current?.click()}
              >
                <img src={printer} alt="" width="192" height="192" />
                <b>{dragging ? 'Drop your files here' : 'Choose your files'}</b>
                <span>PDF, JPG or PNG</span>
                <span className="add-files">
                  <Plus size={19} />
                  Add files
                </span>
                <small className="wide-only">Or drag files here</small>
              </button>
            )
          )}
          <section className="print-controls">
            {reviewing ? (
              <>
                <div className="summary-shop">
                  <Store size={20} />
                  <div>
                    <h2>{shop.name}</h2>
                    <p>{shop.address}</p>
                  </div>
                </div>
                {upload.phase === 'idle' && (
                  <div className="contact-entry">
                    <label>
                      Mobile number <span>· Optional</span>
                      <div>
                        <span>+91</span>
                        <input
                          type="tel"
                          autoComplete="tel-national"
                          inputMode="numeric"
                          aria-label="Mobile number"
                          placeholder="10-digit number"
                          value={contact}
                          maxLength={10}
                          onChange={(e) => {
                            submitId.current = ''
                            setContact(e.target.value)
                          }}
                        />
                      </div>
                    </label>
                    <small>Only for the shop to contact you about your order or pickup.</small>
                  </div>
                )}
                {quote && (
                  <Breakdown title={quote.priced ? 'Estimated total' : 'Price'} value={quote} />
                )}
                <div className="notice">
                  <Clock3 size={18} />
                  <span>
                    Orders expire after 2 hours without a status change. Files expire 1 hour after
                    pickup.
                  </span>
                </div>
              </>
            ) : active ? (
              <>
                <div className="between files-line">
                  <h2>Print settings</h2>
                  {shop.maxFiles > 1 && (
                    <button
                      type="button"
                      className="textlink"
                      disabled={!canAdd}
                      onClick={() => picker.current?.click()}
                    >
                      <Plus size={16} /> Add file
                    </button>
                  )}
                </div>
                <div className="cards">
                  {files.map((f) => (
                    <FileOptions
                      key={f.id}
                      draft={f}
                      shop={shop}
                      expanded={expanded === f.id}
                      toggle={() => setExpanded(expanded === f.id ? '' : f.id)}
                      remove={() => remove(f.id)}
                      change={(patch) => update(f.id, patch)}
                    />
                  ))}
                </div>
                {card.urgentFee != null && (
                  <label className="fa-check urgent-option">
                    <input
                      type="checkbox"
                      checked={urgent}
                      onChange={(e) => {
                        submitId.current = ''
                        setUrgent(e.target.checked)
                      }}
                    />
                    Urgent printing · {money(card.urgentFee)}
                  </label>
                )}
                {changed && (
                  <button
                    className="btn outline"
                    onClick={() => {
                      setUrgent(false)
                      replaceFiles(files.map((f) => ({ ...f, extras: [] })))
                    }}
                  >
                    Reset extras
                  </button>
                )}
                {quote && (
                  <p className="draft-count">
                    {plural(counts.pages, 'printed page')}
                    <i />
                    {plural(counts.sheets, 'sheet')}
                  </p>
                )}
              </>
            ) : (
              takingOrders && (
                <>
                  <h2 className="wide-only">Before you start</h2>
                  <div className="upload-hints">
                    <div>
                      <span>
                        <Files size={20} />
                      </span>
                      <div>
                        <b>Up to {plural(shop.maxFiles, 'file')}</b>
                        <p>{shop.maxFileMB} MB each. Choose options for each file.</p>
                      </div>
                    </div>
                    <div>
                      <span>
                        <Store size={20} />
                      </span>
                      <div>
                        <b>{shop.name}</b>
                        <p>{shop.address}</p>
                      </div>
                    </div>
                    <div>
                      <span>
                        <ShieldCheck size={20} />
                      </span>
                      <div>
                        <b>You’re in control</b>
                        <p>
                          Review the order{card.rates.length ? ' and price' : ''} before sending.
                        </p>
                      </div>
                    </div>
                  </div>
                  <Rates shop={shop} />
                </>
              )
            )}
            {!!files.length && takingOrders && problem && !preparing && !sending && (
              <p role="alert" className="error order-issue">
                {problem}
              </p>
            )}
            {reviewing ? (
              <button
                type="button"
                disabled={sending || !!problem || stale}
                className="btn primary full cta"
                onClick={() => void send()}
              >
                {sending ? (
                  <>
                    <LoaderCircle size={18} className="spin" />
                    Sending request…
                  </>
                ) : failed ? (
                  <>
                    <RefreshCw size={18} /> Retry upload
                  </>
                ) : (
                  <>
                    <Send size={18} />
                    Send print request
                  </>
                )}
              </button>
            ) : takingOrders || active ? (
              <button
                type="button"
                disabled={!!problem || preparing || stale}
                onClick={goReview}
                className="btn primary full cta"
              >
                Review order <ArrowRight size={19} />
                {quote?.priced && <b>{money(quote.total)}</b>}
              </button>
            ) : null}
            {(active || takingOrders) && (
              <div className="fine">
                <LockKeyhole size={14} />
                <span>
                  {reviewing
                    ? failed
                      ? 'Your files and print options are still here.'
                      : sending
                        ? 'Keep this page open until you see your order code.'
                        : 'Only ' + shop.name + ' receives your files.'
                    : 'Files are due for deletion 1 hour after collection or at order expiry.'}
                </span>
              </div>
            )}
          </section>
        </div>
      </main>
      {blocker.state === 'blocked' && !sending && (
        <Dialog title="Leave this order?" close={() => blocker.reset()}>
          <p>If you leave, you’ll need to select your files and print options again.</p>
          <div className="ask-btns">
            <button type="button" className="btn outline" onClick={() => blocker.reset()}>
              Keep editing
            </button>
            <button type="button" className="btn critical" onClick={() => blocker.proceed()}>
              Leave order
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
