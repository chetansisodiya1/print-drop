import { useEffect, useRef, useState } from 'react'
import type { Slot } from './model'
import type { NoticeScan } from './noticeSuggestions'

export function NoticeReader({
  documents,
  add,
}: {
  documents: Slot[]
  add: (items: Slot[]) => void
}) {
  const [file, choose] = useState<File>()
  const [scan, setScan] = useState<NoticeScan>()
  const [selected, select] = useState<string[]>([])
  const [busy, report] = useState('')
  const [error, fail] = useState('')
  const [page, pick] = useState('1')
  const active = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => active.current?.abort(), [])

  function stop() {
    active.current?.abort()
    active.current = undefined
    report('')
  }

  async function read(pdf: File, pageNumber?: number) {
    stop()
    fail('')
    const task = new AbortController()
    active.current = task
    const { signal } = task
    report('Reading the notice…')
    try {
      const { readNotice } = await import('./noticeSuggestions')
      const result = await readNotice(
        pdf,
        {
          signal,
          report: (text) => {
            if (!signal.aborted) report(text)
          },
        },
        pageNumber,
      )
      if (signal.aborted) return
      if (pageNumber && scan) {
        const labels = new Set(scan.found.map((d) => d.label))
        const more = result.found.filter((d) => !labels.has(d.label))
        setScan({ ...scan, found: [...scan.found, ...more] })
        if (!more.length) fail('No new document names found on this page. Check the page manually.')
      } else {
        setScan(result)
        pick(String(result.firstScan ?? 1))
      }
    } catch (error) {
      if (!signal.aborted) fail(error instanceof Error ? error.message : 'Could not read this PDF.')
    } finally {
      if (active.current === task) {
        active.current = undefined
        report('')
      }
    }
  }

  const earlier = new Set(documents.map((d) => d.label.trim().toLowerCase()))
  const choices = scan?.found.filter((d) => !earlier.has(d.label.toLowerCase())) ?? []
  const picked = choices.filter((d) => selected.includes(d.label))
  const remaining = 16 - documents.length
  return (
    <details className="notice-reader">
      <summary>Find document names in a notice PDF</summary>
      <div className="pd-stack">
        <p>
          Choose the official PDF. It stays on this device. Check each suggestion against the notice
          for your post.
        </p>
        <label>
          Official notice PDF
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={(event) => {
              const pdf = event.target.files?.[0]
              if (!pdf) return
              choose(pdf)
              select([])
              setScan(undefined)
              void read(pdf)
            }}
          />
        </label>
        {busy && (
          <div className="fa-actions">
            <span role="status">{busy}</span>
            <button type="button" className="textlink" onClick={stop}>
              Stop reading
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {scan && file && (
          <>
            {scan.limited && (
              <p>
                This notice is long. Only the first 100 pages and up to 60,000 characters per page
                were checked.
              </p>
            )}
            {choices.map((item) => (
              <label className="notice-suggestion" key={item.label}>
                <input
                  type="checkbox"
                  checked={selected.includes(item.label)}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...selected, item.label]
                        : selected.filter((label) => label !== item.label),
                    )
                  }
                />
                <span>
                  <b>{item.label}</b>
                  <small>
                    Page {item.page} · {item.context}
                  </small>
                </span>
              </label>
            ))}
            {choices.length ? (
              <>
                <small>
                  Suggestions start as “Verify later”. Choose Required or Optional for items
                  customers should send.
                </small>
                {picked.length > remaining && (
                  <p>There is room for {remaining} more items in this checklist.</p>
                )}
                <button
                  type="button"
                  className="btn outline"
                  disabled={!!busy || !picked.length || picked.length > remaining}
                  onClick={() => {
                    add(
                      picked.map(({ label }) => ({
                        slot: 'doc-' + crypto.randomUUID(),
                        label,
                        need: 'VERIFY',
                        formats: ['PDF', 'JPG', 'PNG'],
                        maxKB: null,
                        hint: null,
                        when: null,
                      })),
                    )
                    select([])
                  }}
                >
                  Add selected documents ({picked.length})
                </button>
              </>
            ) : (
              !busy && (
                <small role="status">No more suggestions. You can add documents manually.</small>
              )
            )}
            <div className="fa-actions">
              <label>
                Scanned page
                <input
                  aria-label="Scanned page"
                  type="text"
                  inputMode="numeric"
                  value={page}
                  onChange={(e) => pick(e.target.value)}
                />
                <small>1 to {scan.pages}</small>
              </label>
              <button
                type="button"
                className="btn outline"
                disabled={
                  !!busy || !/^\d+$/.test(page) || Number(page) < 1 || Number(page) > scan.pages
                }
                onClick={() => void read(file, Number(page))}
              >
                Read scanned page
              </button>
            </div>
            <small>For scans, use Hindi and English text recognition on one page at a time.</small>
          </>
        )}
      </div>
    </details>
  )
}
