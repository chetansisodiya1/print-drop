import { CircleAlert, CircleCheck, CloudUpload, Info, WalletMinimal, Pencil } from 'lucide-react'
import { Alert, FileHeader, PrintCount } from '../components/common'
import { copies, instructions, type DraftFile } from '../model'

export type UploadState = {
  phase: 'idle' | 'uploading' | 'failed'
  percent: Record<string, number>
  error?: string
}
export const idle: UploadState = { phase: 'idle', percent: {} }

function ReviewNotes() {
  return (
    <div className="review-notes">
      <div className="start">
        <WalletMinimal size={18} />
        <div>
          <h3>Pay the shop directly</h3>
          <p>
            Check the confirmed price on your tracking page. Pay by cash at pickup or use the shop’s
            UPI details when available.
          </p>
        </div>
      </div>
    </div>
  )
}

export function Review({
  files,
  edit,
  upload,
}: {
  files: DraftFile[]
  edit: (id: string) => void
  upload: UploadState
}) {
  const failed = upload.phase === 'failed'
  const sending = upload.phase !== 'idle'
  const finished = files.every((f) => upload.percent[f.id] === 100)
  return (
    <>
      <div className="review-files">
        {files.map((f) => {
          const pdf = f.contentType === 'application/pdf'
          const percent = upload.percent[f.id] || 0
          const ok = percent === 100
          const started = f.id in upload.percent
          const error = failed && !ok && started
          return (
            <article key={f.id} className="review-file">
              <FileHeader file={f}>
                {!sending ? (
                  <button
                    type="button"
                    className="textlink"
                    aria-label={'Edit ' + f.name}
                    onClick={() => edit(f.id)}
                  >
                    <Pencil size={15} />
                    Edit
                  </button>
                ) : ok ? (
                  <CircleCheck className="ok" size={20} />
                ) : error ? (
                  <CircleAlert className="error" size={20} />
                ) : (
                  <CloudUpload size={20} />
                )}
              </FileHeader>
              {!sending ? (
                <p className="spec">
                  {copies(f.copies)}
                  {pdf && <> · {f.custom ? 'Pages ' + f.pageRange : 'All pages'}</>} · {f.paperSize}
                  {' · '}
                  {f.colorMode === 'COLOUR' ? 'Colour' : 'Black & white'} ·{' '}
                  {f.sides === 'DOUBLE' ? 'Double-sided' : 'Single-sided'}
                </p>
              ) : (
                <>
                  <div
                    className={'meter' + (ok ? ' finished' : error ? ' failed' : '')}
                    role="progressbar"
                    aria-label={f.name}
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <span style={{ width: percent + '%' }} />
                  </div>
                  <div className="between meter-label">
                    <span>
                      {ok ? 'Uploaded' : error ? 'Interrupted' : !started ? 'Waiting' : 'Uploading'}
                    </span>
                    <span>{percent}%</span>
                  </div>
                </>
              )}
            </article>
          )
        })}
        {!sending && <PrintCount files={files.map(instructions)} />}
      </div>
      {failed ? (
        <>
          <Alert>{upload.error}</Alert>
          <button className="textlink" type="button" onClick={() => edit(files[0].id)}>
            Back to files and options
          </button>
        </>
      ) : sending ? (
        <div className="notice" role="status">
          <Info size={18} />
          <div>
            {finished
              ? 'Confirming your order…'
              : 'Keep this page open. Your order will appear in the queue once all files are ready.'}
          </div>
        </div>
      ) : (
        <ReviewNotes />
      )}
    </>
  )
}
