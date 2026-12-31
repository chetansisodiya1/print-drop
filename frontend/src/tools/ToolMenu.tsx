import { ArrowRight, Image, PenLine, FileDown, ScanLine, ScanText, Files } from 'lucide-react'
import { useId } from 'react'

export const tools = {
  photo: {
    title: 'Photo Resizer',
    hint: 'Set the dimensions and file size for a passport photo.',
    icon: Image,
    tone: 'lilac',
  },
  signature: {
    title: 'Signature Resizer',
    hint: 'Crop a signature and fit it within the upload limit.',
    icon: PenLine,
    tone: 'peach',
  },
  pdf: {
    title: 'PDF Compressor',
    hint: 'Reduce a PDF to a target size and check each page.',
    icon: FileDown,
    tone: 'rose',
  },
  scan: {
    title: 'Document Scanner',
    hint: 'Capture, crop and combine pages into one PDF.',
    icon: ScanLine,
    tone: 'mint',
  },
  fill: {
    title: 'Auto Form Fill',
    hint: 'Read applicant details from a document and check them before use.',
    icon: ScanText,
    tone: 'lilac',
  },
  compare: {
    title: 'Mismatch Detection',
    hint: 'Compare the name and date of birth on two documents.',
    icon: Files,
    tone: 'lemon',
  },
}
export type Tool = keyof typeof tools

export function ToolAction({
  title,
  hint,
  select,
}: {
  title: string
  hint: string
  select: (button: HTMLButtonElement) => void
}) {
  const detail = useId()
  return (
    <div>
      <strong>
        <button
          type="button"
          className="tool-action"
          aria-describedby={detail}
          onClick={(event) => select(event.currentTarget)}
        >
          {title}
        </button>
      </strong>
      <small id={detail}>{hint}</small>
    </div>
  )
}

export function ToolMenu({ select, file }: { select: (key: Tool) => void; file?: File }) {
  const pdf = file?.type === 'application/pdf'
  return (
    <div className="tool-menu">
      {(Object.keys(tools) as Tool[]).map((key) => {
        if (file && (pdf ? ['photo', 'signature', 'scan'].includes(key) : key === 'pdf'))
          return null
        const { title, hint, icon: Icon, tone } = tools[key]
        return (
          <div className="tool-option" key={key}>
            <span style={{ background: 'var(--' + tone + ')' }}>
              <Icon size={23} />
            </span>
            <ToolAction title={title} hint={hint} select={() => select(key)} />
            <ArrowRight size={17} />
          </div>
        )
      })}
    </div>
  )
}
export const fieldNames: Record<string, string> = {
  APPLICANT: 'Full name',
  DOB: 'Date of birth',
  ADDRESS: 'Address',
  PHONE: 'Phone number',
  EMAIL: 'Email address',
}
function normal(key: string, s: string) {
  const text = s.trim().toLowerCase().replace(/\s+/g, ' ')
  if (key !== 'DOB') return text
  const date = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/)
  return date ? date[3] + '-' + date[2].padStart(2, '0') + '-' + date[1].padStart(2, '0') : text
}
export function Comparison({
  first,
  second,
}: {
  first: Record<string, string>
  second: Record<string, string>
}) {
  return (
    <section className="pd-stack" aria-live="polite">
      <h3>Check for differences</h3>
      {['APPLICANT', 'DOB'].map((key) => {
        const a = normal(key, first[key] || ''),
          b = normal(key, second[key] || '')
        const status = !a || !b ? 'Check manually' : a === b ? 'Match' : 'Mismatch'
        return (
          <div className="pd-card" key={key}>
            <div className="between">
              <b>{fieldNames[key]}</b>
              <span
                className={
                  'fa-chip ' +
                  (status === 'Match'
                    ? 'fa-green'
                    : status === 'Mismatch'
                      ? 'fa-orange'
                      : 'fa-amber')
                }
              >
                {status}
              </span>
            </div>
            <p>First document · {first[key] || 'Not found'}</p>
            <p>Second document · {second[key] || 'Not found'}</p>
          </div>
        )
      })}
      <small>Confirm any differences with the applicant before using these details.</small>
    </section>
  )
}
