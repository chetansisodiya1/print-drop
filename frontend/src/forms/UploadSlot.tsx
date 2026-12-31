import { useState } from 'react'
import { Alert } from '../components/common'
import { FileTools } from '../tools/DocumentTools'
import { formats, limitKB, needs, type Slot } from './model'
import { FileRequirements } from './shared'

// Existing requests can still ask a customer to replace one separately uploaded document.
export function UploadSlot({
  doc,
  limit,
  file,
  choose,
  onFields,
}: {
  doc: Slot
  limit: number
  file?: File
  choose: (f?: File) => void
  onFields?: (v: Record<string, string>) => void
}) {
  const [error, set] = useState('')
  function pick(f?: File) {
    set('')
    if (
      f &&
      (!doc.formats.some((t) => formats[t] === f.type) || f.size > limitKB(doc, limit) * 1024)
    ) {
      set('Check the file type and size for this item.')
      return
    }
    choose(f)
  }
  return (
    <div className="pd-card pd-stack">
      <strong>
        {doc.label} · {needs[doc.need]}
      </strong>
      <FileRequirements doc={doc} maxMB={limit} />
      {doc.need !== 'VERIFY' && (
        <>
          <input
            type="file"
            id={'slot-' + doc.slot}
            aria-label={doc.label}
            accept={doc.formats.map((t) => formats[t]).join(',')}
            onChange={(e) => {
              pick(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          {file && (
            <div className="between">
              {file.name}
              <button type="button" className="textlink" onClick={() => pick()}>
                Remove
              </button>
            </div>
          )}
          {error && <Alert>{error}</Alert>}
          <FileTools file={file} onFile={pick} onFields={onFields} maxKB={limitKB(doc, limit)} />
        </>
      )}
    </div>
  )
}
