import { useState } from 'react'
import { catalogue } from './catalogue'
import { withPdf } from './files'
import { Preview, useJob, TaskStatus, Result, useUrl } from './controls'
import type { Options, Output } from './outputs'
import { bytes } from '../model'
import { Copy } from '../components/common'

function Settings({ id }: { id: string }) {
  const num = (name: string, label: string, value: number, max = 100, min = 0) => (
    <label>
      {label}
      <input name={name} type="number" required min={min} max={max} defaultValue={value} />
    </label>
  )
  const pick = (name: string, label: string, ...values: string[]) => (
    <label>
      {label}
      <select name={name}>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  )
  const label = (
    <label>
      Text
      <input required name="label" maxLength={100} />
    </label>
  )
  const pos = (
    <>
      {num('page', 'Page', 1, 500, 1)}
      {num('x', 'From left (%)', 10, 99)}
      {num('y', 'From bottom (%)', 10, 99)}
    </>
  )
  const dpi = num('dpi', 'Resolution (DPI)', 300, 2400, 1)
  switch (id) {
    case 'split':
      return num('size', 'Pages per file', 1, 500, 1)
    case 'organize':
    case 'remove':
    case 'extract':
    case 'blank':
    case 'rotate':
      return (
        <>
          <label>
            Pages {id === 'rotate' || id === 'blank' ? '(empty for all)' : ''}
            <input
              name="pages"
              placeholder="1, 3-5, 2"
              required={id !== 'rotate' && id !== 'blank'}
            />
          </label>
          {id === 'rotate' && pick('turn', 'Clockwise', '90', '180', '270')}
        </>
      )
    case 'odd':
      return pick('side', 'Keep pages', 'Odd', 'Even')
    case 'cropPdf':
    case 'crop':
      return num('trim', 'Trim each edge (%)', 5, 45, 1)
    case 'imagesPdf':
    case 'resizePdf':
      return pick('paper', 'Paper size', 'A4', 'A3', 'A5', 'Letter')
    case 'nup':
      return pick('n', 'Pages per side', '2', '4', '6')
    case 'booklet':
      return (
        <p>
          Print A4 landscape, actual size, flip on short edge. Blank pages are added for folding.
        </p>
      )
    case 'metadata':
      return (
        <>
          {['Title', 'Author', 'Subject'].map((k) => (
            <label key={k}>
              {k} (leave empty to keep)
              <input name={k} />
            </label>
          ))}
        </>
      )
    case 'sign':
      return (
        <>
          <label>
            Signature image
            <input type="file" name="signature" required accept="image/png,image/jpeg" />
          </label>
          {pos}
          {num('width', 'Width (%)', 25, 100, 1)}
        </>
      )
    case 'annotate':
      return (
        <>
          {label}
          {pos}
        </>
      )
    case 'header':
      return (
        <>
          {label}
          {pick('where', 'Placement', 'Top', 'Bottom')}
        </>
      )
    case 'bates':
      return (
        <>
          {label}
          {num('start', 'First number', 1, 999999)}
        </>
      )
    case 'watermark':
    case 'label':
    case 'mark':
      return label
    case 'passport':
      return (
        <>
          {num('w', 'Width (mm)', 35, 95, 10)}
          {num('h', 'Height (mm)', 45, 120, 10)}
          {num('copies', 'Copies', 8, 48, 1)}
          <p>
            Photos are centre cropped. Check the required dimensions before printing at actual size.
          </p>
        </>
      )
    case 'convert':
      return pick('format', 'Save as', 'JPEG', 'PNG', 'WebP')
    case 'compress':
      return num('kb', 'Target KB', 200, 20480, 1)
    case 'upscale':
      return pick('scale', 'Enlargement', '2', '3', '4')
    case 'flip':
      return pick(
        'direction',
        'Transform',
        '90',
        '180',
        '270',
        'Mirror horizontally',
        'Mirror vertically',
      )
    case 'border':
      return (
        <>
          {num('border', 'Border (px)', 20, 500, 1)}
          <label>
            Colour
            <input type="color" name="color" />
          </label>
        </>
      )
    case 'ink':
    case 'bw':
    case 'transparent':
      return num('threshold', 'Lightness threshold (0–255)', id === 'transparent' ? 235 : 160, 255)
    case 'adjust':
      return (
        <>
          {num('brightness', 'Brightness (%)', 110, 200)}
          {num('contrast', 'Contrast (%)', 110, 200)}
          {num('saturation', 'Saturation (%)', 100, 200)}
        </>
      )
    case 'join':
      return pick('direction', 'Direction', 'Vertical', 'Horizontal')
    case 'tiles':
      return (
        <>
          {num('rows', 'Rows', 2, 8, 1)}
          {num('cols', 'Columns', 2, 8, 1)}
        </>
      )
    case 'info':
      return dpi
    case 'dpi':
      return (
        <>
          {num('w', 'Width (px)', 1200, 100000, 1)}
          {num('h', 'Height (px)', 1800, 100000, 1)}
          {dpi}
        </>
      )
    case 'age':
    case 'days':
      return (
        <>
          <label>
            {id === 'age' ? 'Date of birth' : 'Start date'}
            <input required name="from" type="date" />
          </label>
          <label>
            {id === 'age' ? 'Cutoff date' : 'End date'}
            <input required name="to" type="date" />
          </label>
        </>
      )
    case 'gst':
      return (
        <>
          <label>
            Amount (₹)
            <input required type="number" min="0" max="1000000000" step="0.01" name="amount" />
          </label>
          <label>
            GST (%)
            <input
              name="rate"
              required
              type="number"
              step="0.01"
              min="0"
              max="100"
              defaultValue="18"
            />
          </label>
          {pick('method', 'Amount', 'Excludes GST', 'Includes GST')}
        </>
      )
    case 'count':
    case 'qr':
    case 'barcode':
    case 'changeCase':
      return (
        <>
          <label>
            Text
            <textarea
              name="text"
              required
              maxLength={id === 'qr' ? 500 : id === 'barcode' ? 60 : 50000}
            />
          </label>
          {id === 'changeCase' && pick('style', 'Format', 'UPPERCASE', 'lowercase', 'Title Case')}
        </>
      )
  }
}
function PdfPreview({ file }: { file: File }) {
  const [pages, set] = useState(0),
    [page, go] = useState(1)
  const job = useJob()
  return pages ? (
    <Preview
      source={{ type: 'application/pdf', file, pages }}
      page={page}
      change={go}
      label="Output preview"
    />
  ) : (
    <>
      <button
        className="btn outline"
        type="button"
        disabled={!!job.progress}
        onClick={() =>
          void job.run(
            'Opening PDF…',
            ({ signal }) => withPdf(file, signal, async (doc) => doc.numPages),
            set,
          )
        }
      >
        Preview PDF
      </button>
      <TaskStatus job={job} />
    </>
  )
}
export default function Utility({
  id,
  files,
  setFiles,
}: {
  id: string
  files: File[]
  setFiles: (files: File[]) => void
}) {
  const { accept, multiple, title, group } = catalogue[id]
  const [out, show] = useState<Output>(),
    [fields, edit] = useState<
      { name: string; value: string; check: boolean; multiline: boolean }[]
    >([])
  const job = useJob(),
    url = useUrl(out instanceof File && out.type.startsWith('image/') ? out : undefined)
  function update(next: File[]) {
    job.cancel()
    show(undefined)
    setFiles(next)
    edit([])
    if (id === 'fillPdf' && next.length && next[0].size <= 20 * 1024 ** 2)
      void job.run(
        'Reading fields…',
        async () => (await import('./pdfActions')).formFields(next[0]),
        edit,
      )
  }
  return (
    <form
      className={'pd-stack utility-editor' + (out != null ? ' has-output' : '')}
      onChange={(e) => {
        if (!(e.target instanceof HTMLInputElement) || e.target.type !== 'file' || e.target.name) {
          show(undefined)
          job.cancel()
        }
      }}
      onSubmit={(e) => {
        e.preventDefault()
        show(undefined)
        const data = new FormData(e.currentTarget)
        const opts = Object.fromEntries(data) as Options
        void job.run(
          'Preparing…',
          async (j) => {
            if (accept && !files.length) throw Error('Choose a file first.')
            if (
              files.length > 40 ||
              files.some((f) => f.size > 20 * 1024 ** 2) ||
              files.reduce((s, f) => s + f.size, 0) > 60 * 1024 ** 2
            )
              throw Error('Use up to 40 files, 20 MB each and 60 MB in total.')
            if (['mix', 'comparePdf', 'same', 'idSheet'].includes(id) && files.length !== 2)
              throw Error('Choose exactly two files.')
            if (['merge', 'combineText', 'join', 'collage'].includes(id) && files.length < 2)
              throw Error('Choose at least two files.')
            if (accept === 'application/pdf')
              return (await import('./pdfActions')).pdfAction(
                id,
                files,
                opts,
                j,
                data.get('signature') as File,
              )
            if (id === 'readQr' || group === 'Photos' || group === 'Print')
              return (await import('./photoActions')).photoAction(id, files, opts, j)
            return (await import('./deskActions')).deskAction(id, files, opts, j)
          },
          show,
        )
      }}
    >
      <section className="pd-stack pd-card utility-settings">
        <h2>{accept ? 'Files & options' : 'Options'}</h2>
        {accept && (
          <label className="utility-file">
            {multiple ? 'Add files' : 'Choose file'}
            <input
              type="file"
              accept={accept}
              multiple={multiple}
              onChange={(e) => {
                const list = Array.from(e.target.files || [])
                e.target.value = ''
                if (list.length) update(multiple ? [...files, ...list] : list)
              }}
            />
          </label>
        )}
        {files.map((f, i) => (
          <div className="fa-actions" key={i}>
            <span style={{ overflowWrap: 'anywhere' }}>
              {i + 1}. {f.name} · {bytes(f.size)}
            </span>
            {i > 0 && (
              <button
                type="button"
                className="textlink"
                onClick={() => {
                  const a = files.slice()
                  a.splice(i, 1)
                  a.splice(i - 1, 0, f)
                  update(a)
                }}
              >
                Move up
              </button>
            )}
            <button
              type="button"
              className="textlink"
              onClick={() => update(files.filter((_, k) => k !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        {['nup', 'booklet', 'resizePdf', 'textPdf', 'office'].includes(id) && (
          <small>Creates image-based PDF pages. Text will no longer be selectable.</small>
        )}
        {id === 'office' && files[0]?.name.toLowerCase().endsWith('.xlsx') && (
          <small>
            This local copy uses saved cell values. Formula results can be missing or out of date.
            Check totals before printing.
          </small>
        )}
        {['sign', 'annotate', 'watermark', 'header', 'bates', 'number'].includes(id) && (
          <small>
            Check placement in the downloaded copy, especially on rotated pages. PDF labels use
            standard Latin fonts.
          </small>
        )}
        <Settings id={id} />
        {id === 'fillPdf' && (
          <small>
            Hindi and English text stays editable. Preview the PDF before printing or sharing it.
          </small>
        )}
        {fields.map((f, i) => (
          <label key={f.name}>
            {f.name}
            {f.check ? (
              <input name={'f' + i} type="checkbox" defaultChecked={f.value === 'yes'} />
            ) : f.multiline ? (
              <textarea name={'f' + i} defaultValue={f.value} />
            ) : (
              <input name={'f' + i} defaultValue={f.value} />
            )}
          </label>
        ))}
        <TaskStatus job={job} />
        <button
          className="btn primary"
          disabled={!!job.progress || (id === 'fillPdf' && !fields.length)}
        >
          {title}
        </button>
      </section>
      {out != null && (
        <section className="pd-card pd-stack utility-output">
          <h2>Result</h2>
          {typeof out === 'string' ? (
            <div role="status">
              <pre>{out}</pre>
              <Copy value={out} label="Result" className="btn outline">
                Copy result
              </Copy>
            </div>
          ) : (
            out && (
              <>
                <Result file={out} detail="Ready to save" />
                {out.type === 'application/pdf' && <PdfPreview file={out} />}
                {url && <img src={url} alt="Output preview" />}
              </>
            )
          )}
        </section>
      )}
    </form>
  )
}
