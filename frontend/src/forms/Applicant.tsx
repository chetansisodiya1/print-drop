import { Copy as CopyIcon } from 'lucide-react'
import { Copy } from '../components/common'
import { labels, type Definition, type Details } from './model'

// Only older requests contain answers. They remain readable until the existing cleanup deadline.
export function AnswerList({
  form,
  value,
  original,
  copy = false,
}: {
  form: Definition
  value: Details
  original?: Details
  copy?: boolean
}) {
  const rows = [
    { label: 'Applicant’s full name', text: value.applicant, old: original?.originalName },
    ...form.fields.map(({ key }) => ({
      label: labels[key],
      text: value.answers[key],
      old: original?.originalAnswers[key],
    })),
  ]
  return (
    <dl className="fa-answers">
      {rows
        .filter((row) => row.text || row.old)
        .map(({ label, text, old }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <span className="grow fa-preserve">
                {text || 'Removed'}
                {original && old !== text && (
                  <small className="fa-diff">
                    {old ? 'Originally “' + old + '”' : 'Added by the shop'}
                  </small>
                )}
              </span>
              {copy && text && (
                <Copy label={label} value={text} className="iconbtn">
                  <CopyIcon size={15} />
                </Copy>
              )}
            </dd>
          </div>
        ))}
    </dl>
  )
}
