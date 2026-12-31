import { services } from '../pricing/pricing'
import { money } from '../payments/PaymentPanel'
import { useId, type ReactNode } from 'react'
import { ChevronDown, Info, Minus, Plus, Trash2 } from 'lucide-react'
import { Thumb } from '../components/common'
import {
  fileMeta,
  fileOptions,
  instructions,
  pageError,
  type DraftFile,
  type Paper,
  type PublicShop,
} from '../model'

type Option<T extends string> = readonly [T, ReactNode]
function Choice<T extends string>({
  title,
  value,
  items,
  onChange,
}: {
  title: string
  value: T
  items: readonly Option<T>[]
  onChange: (option: T) => void
}) {
  return (
    <div className="property">
      <span>{title}</span>
      {items.length === 1 ? (
        <small>{items[0][1]}</small>
      ) : (
        <div className="seg" role="group" aria-label={title}>
          {items.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={key === value ? 'chosen' : ''}
              aria-pressed={key === value}
              onClick={() => onChange(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

type FileProps = {
  draft: DraftFile
  shop: PublicShop
  expanded: boolean
  toggle: () => void
  change: (patch: Partial<DraftFile>) => void
  remove: () => void
}
export function FileOptions({ draft: f, shop, expanded, toggle, change, remove }: FileProps) {
  const id = useId()
  const error = f.custom ? pageError(f.pageRange, f.pageCount) : ''
  const replacement: Partial<DraftFile> = {}
  const available: string[] = []
  if (!shop.sizes.includes(f.paperSize)) {
    replacement.paperSize = shop.sizes[0]
    available.push(shop.sizes[0])
  }
  if (!shop.colour && f.colorMode === 'COLOUR') {
    replacement.colorMode = 'BLACK_AND_WHITE'
    available.push('black & white')
  }
  if (!shop.duplex && f.sides === 'DOUBLE') {
    replacement.sides = 'SINGLE'
    available.push('single-sided')
  }
  const paper = shop.sizes.map((size) => [size, size] as const)
  const hint =
    f.pageCount === 2
      ? 'Enter 1 or 2.'
      : f.pageCount < 5
        ? 'For example, 1, 3'
        : 'For example, 1, 3-5'
  return (
    <article
      className={'file-card' + (expanded ? ' expanded' : '')}
      id={'file-' + f.id}
      aria-label={f.name}
    >
      <div className="row file-label">
        <Thumb file={f} />
        <button
          type="button"
          className="grow opener"
          onClick={toggle}
          aria-expanded={expanded}
          aria-controls={id}
        >
          <span className="file-name filename">{f.name}</span>
          <span className="file-meta">
            {expanded
              ? fileMeta(f)
              : available.length
                ? 'Update print options'
                : error
                  ? 'Check the page range'
                  : fileOptions(instructions(f))}
          </span>
        </button>
        {expanded ? (
          <button
            type="button"
            className="iconbtn"
            aria-label={'Remove ' + f.name}
            onClick={remove}
          >
            <Trash2 size={17} />
          </button>
        ) : (
          <button
            type="button"
            className="iconbtn"
            onClick={toggle}
            aria-label={'Edit options for ' + f.name}
          >
            <ChevronDown size={18} />
          </button>
        )}
      </div>
      <div id={id} hidden={!expanded}>
        {!!available.length && (
          <div className="notice changed-options" role="status">
            <Info size={16} />
            <div>
              The shop changed its print options.
              <button className="textlink" type="button" onClick={() => change(replacement)}>
                Use {available.join(', ')}
              </button>
            </div>
          </div>
        )}
        <div
          className={
            'properties' +
            (f.contentType === 'application/pdf' && f.pageCount > 1 ? ' multiple-pages' : '')
          }
        >
          <div className="property">
            <span>Copies</span>
            <div className="stepper" role="group" aria-label="Number of copies">
              <button
                type="button"
                aria-label="Remove a copy"
                disabled={f.copies <= 1}
                onClick={() => change({ copies: f.copies - 1 })}
              >
                <Minus size={16} />
              </button>
              <b aria-live="polite">{f.copies}</b>
              <button
                type="button"
                aria-label="Add a copy"
                disabled={f.copies >= 99}
                onClick={() => change({ copies: f.copies + 1 })}
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
          {f.contentType === 'application/pdf' && f.pageCount > 1 && (
            <>
              <Choice
                title="Pages"
                value={f.custom ? 'some' : 'all'}
                items={[
                  ['all', 'All pages'],
                  ['some', 'Custom'],
                ]}
                onChange={(v) => change({ custom: v === 'some' })}
              />
              {f.custom && (
                <div className="range-field">
                  <label htmlFor={'pages-' + id}>Page range</label>
                  <input
                    id={'pages-' + id}
                    aria-describedby={'help-' + id}
                    aria-invalid={!!error && !!f.pageRange}
                    autoComplete="off"
                    placeholder={f.pageCount >= 5 ? '1, 3-5' : f.pageCount === 3 ? '1, 3' : '1'}
                    maxLength={200}
                    value={f.pageRange}
                    onChange={(e) => change({ pageRange: e.target.value })}
                  />
                  <span id={'help-' + id} className={error && f.pageRange ? 'error' : ''}>
                    {f.pageRange && error ? error : `Pages 1–${f.pageCount}. ${hint}`}
                  </span>
                </div>
              )}
            </>
          )}
          <Choice<Paper>
            title="Paper"
            value={f.paperSize}
            items={paper}
            onChange={(paperSize) => change({ paperSize })}
          />
          {shop.colour ? (
            <Choice<DraftFile['colorMode']>
              title="Ink"
              value={f.colorMode}
              items={[
                [
                  'BLACK_AND_WHITE',
                  <>
                    <i className="bw-dot" />
                    B&amp;W
                  </>,
                ],
                [
                  'COLOUR',
                  <>
                    <i className="colour-dot" />
                    Colour
                  </>,
                ],
              ]}
              onChange={(colorMode) => change({ colorMode })}
            />
          ) : (
            <div className="property">
              <span>Ink</span>
              <small>Black &amp; white only</small>
            </div>
          )}
          {shop.duplex ? (
            <Choice<DraftFile['sides']>
              title="Sides"
              value={f.sides}
              items={[
                ['SINGLE', 'Single'],
                ['DOUBLE', 'Double'],
              ]}
              onChange={(sides) => change({ sides })}
            />
          ) : (
            <div className="property">
              <span>Sides</span>
              <small>Single-sided only</small>
            </div>
          )}
          {shop.pricing.card.extras.length > 0 && (
            <strong className="extras-label">Finishing &amp; extras</strong>
          )}
          {shop.pricing.card.extras.map((x) => (
            <label className="fa-check" key={x.service}>
              <input
                type="checkbox"
                checked={!!f.extras?.includes(x.service)}
                onChange={(e) =>
                  change({
                    extras: e.target.checked
                      ? [...(f.extras || []), x.service]
                      : f.extras?.filter((s) => s !== x.service),
                  })
                }
              />
              {services[x.service]} · {money(x.price)} per {x.unit.toLowerCase()}
            </label>
          ))}
        </div>
      </div>
    </article>
  )
}
