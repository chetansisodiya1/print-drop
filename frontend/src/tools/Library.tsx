import { appleKeyboard, useSearchShortcut } from '../components/useSearchShortcut'
import { Fragment, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  Calculator,
  Combine,
  ContactRound,
  FileOutput,
  FileType,
  Image,
  Images,
  QrCode,
  Replace,
  ScanQrCode,
  ScanText,
  Scissors,
  Search,
  Star,
  type LucideIcon,
} from 'lucide-react'
import folder from '../assets/folder.webp'
import { catalogue, groups, type Group } from './catalogue'
import { ToolAction, tools, type Tool } from './ToolMenu'

const entries: Record<string, { title: string; hint: string }> = { ...catalogue, ...tools }
const headings: Record<string, string> = {
  pdf: 'Size and pages',
  gray: 'Prepare for print',
  jpg: 'Convert and extract',
  watermark: 'Add labels and signatures',
  fillPdf: 'Forms and document details',
  photo: 'Resize and convert',
  crop: 'Crop and frame',
  transparent: 'Clean up a photo or scan',
  label: 'Labels, details and layouts',
}
const aliases: Record<string, string> = {
  convert: 'jpg to png png to jpg jpeg to jpg heif',
  imagesPdf: 'jpg jpeg png image to pdf',
  fill: 'ocr hindi english autofill',
  compare: 'mismatch check',
  scan: 'camera scan to pdf',
  mix: 'combine scans',
  merge: 'join combine pdf',
  passport: 'passport size photo',
  readQr: 'scan qr code reader',
  officePdf: 'docx xlsx pptx word excel powerpoint slides presentation spreadsheet print',
  office: 'docx xlsx pptx word excel powerpoint extract text',
  sign: 'signature',
  nup: 'n up 2 4 6 print',
}
const popular = ['photo', 'officePdf', 'scan', 'pdf', 'signature', 'fill', 'compare', 'merge']
const category: Record<Group, Tool[]> = {
  PDF: ['pdf'],
  Photos: ['photo', 'signature'],
  Print: ['scan'],
  Files: ['fill', 'compare'],
  Counter: [],
}
const shortcuts: Record<string, [LucideIcon, string, string]> = {
  officePdf: [FileOutput, 'ice', 'Convert Word, Excel or PowerPoint.'],
  merge: [Combine, 'pink', 'Put several PDFs into one file.'],
  booklet: [BookOpen, 'peach', 'Arrange pages for folded printing.'],
  passport: [ContactRound, 'ice', 'Lay out printable passport photos.'],
  qr: [QrCode, 'mint', 'Create a QR for a link or text.'],
  age: [Calculator, 'lilac', 'Check age on a cutoff date.'],
  imagesPdf: [Images, 'lilac', 'Turn photos into a single PDF.'],
  split: [Scissors, 'peach', 'Save individual pages together.'],
  readQr: [ScanQrCode, 'ice', 'Read a code on a saved image.'],
  convert: [Replace, 'mint', 'Change an image format.'],
  office: [FileType, 'gray', 'Extract local text from Office files.'],
}
function card(id: string) {
  const base = tools[id as Tool]
  if (base)
    return {
      ...base,
      summary: {
        photo: 'Crop to size and set a KB limit.',
        scan: 'Crop and combine scanned pages.',
        signature: 'Fit a signature into a form.',
        pdf: 'Make a smaller file for upload.',
        fill: 'Read and review applicant details.',
        compare: 'Compare names and birth dates.',
      }[id as Tool],
    }
  const entry = catalogue[id]
  const [icon, tone, summary] = shortcuts[id] ?? groups[entry.group]
  return { title: entry.title, icon, tone, summary: summary || entry.hint }
}

function stored(key: string) {
  try {
    const value = JSON.parse(localStorage.getItem('pd-' + key) || '[]')
    if (Array.isArray(value))
      return value.filter(
        (id): id is string => typeof id === 'string' && Object.hasOwn(entries, id),
      )
  } catch {
    /* Browser storage may be disabled. */
  }
  return [] as string[]
}
export function useSavedTools(key: 'stars' | 'recent') {
  const [ids, set] = useState(() => stored(key))
  function save(next: string[]) {
    set(next)
    try {
      localStorage.setItem('pd-' + key, JSON.stringify(next))
    } catch {
      /* Keep the list usable in memory. */
    }
  }
  return [ids, save] as const
}

function ToolArtwork() {
  return (
    <div className="dt-art" aria-hidden="true">
      <svg viewBox="0 0 350 240" stroke="currentColor" fill="none" className="dt-waves">
        {Array.from({ length: 34 }, (_, i) => (
          <path
            key={i}
            d={`M${-93 + i * 7} 268 C${100 + i * 8} ${240 - i * 4} ${33 + i * 6} ${75 - i * 5} ${325 + i * 4} ${91 - i * 6}`}
          />
        ))}
      </svg>
      <img alt="" src={folder} width={217} height={217} />
      <span>
        <ScanText size={26} />
      </span>
      <span>
        <Scissors size={24} />
      </span>
      <span>
        <Image size={24} />
      </span>
    </div>
  )
}

type LibraryProps = {
  select: (id: string, trigger: HTMLButtonElement) => void
  recent: string[]
  clearRecent: () => void
}
export function Library({ select, recent, clearRecent }: LibraryProps) {
  const [query, search] = useState('')
  const [section, tab] = useState('Popular')
  const [stars, saveStars] = useSavedTools('stars')
  const input = useSearchShortcut()
  const term = query.trim().toLowerCase()
  const ids = term
    ? Object.keys(entries).filter((id) => {
        const { title, hint } = entries[id]
        const text = [title, hint, aliases[id], card(id).summary].join(' ').toLowerCase()
        return term.split(/\s+/).every((word) => text.includes(word))
      })
    : section === 'Popular'
      ? popular
      : section === 'Favourites'
        ? stars
        : section === 'Recent'
          ? recent
          : [
              ...category[section as Group],
              ...Object.keys(catalogue).filter((k) => catalogue[k].group === section),
            ]
  return (
    <div className="dt-library">
      <header className="dt-hero">
        <div>
          <div className="row">
            <h1>Document tools</h1>
            <span className="dt-badge">{Object.keys(entries).length} tools</span>
          </div>
          <p>Resize photos, prepare forms and get files ready to print.</p>
          <label className="tool-search">
            <Search size={18} />
            <input
              type="search"
              ref={input}
              value={query}
              placeholder="Search tools, e.g. photo resizer or JPG to PDF"
              aria-label="Search tools"
              aria-keyshortcuts={appleKeyboard ? 'Meta+K' : 'Control+K'}
              autoComplete="off"
              onChange={(e) => search(e.target.value)}
            />
            <kbd aria-hidden="true">{appleKeyboard ? '⌘' : 'Ctrl'} K</kbd>
          </label>
        </div>
        <ToolArtwork />
      </header>
      <div className="tool-tabs" role="group" aria-label="Tool categories">
        {['Popular', 'Favourites', ...Object.keys(groups), 'Recent'].map((s) => (
          <button
            type="button"
            aria-pressed={!term && s === section}
            key={s}
            onClick={() => {
              tab(s)
              search('')
            }}
          >
            {s}
          </button>
        ))}
      </div>
      <span className="sr" role="status">
        {ids.length} {ids.length === 1 ? 'tool' : 'tools'} {term ? 'found' : 'in ' + section}
      </span>
      {!ids.length && (
        <p className="dt-empty">
          {term
            ? 'No matching tools. Try PDF, scan or photo.'
            : section === 'Recent'
              ? 'Tools you open will appear here.'
              : 'Select the star beside a tool to keep it here.'}
        </p>
      )}
      <div className="tool-menu dt-grid">
        {ids.map((id) => {
          const { icon: Icon, tone, title, summary } = card(id)
          const favourite = stars.includes(id)
          return (
            <Fragment key={id}>
              {!term && ['PDF', 'Photos'].includes(section) && headings[id] && (
                <h2>{headings[id]}</h2>
              )}
              <div className="tool-card">
                <div className="tool-option dt-launch">
                  <span className="dt-icon" data-tone={tone}>
                    <Icon size={23} />
                  </span>
                  <ToolAction
                    title={title}
                    hint={summary}
                    select={(button) => select(id, button)}
                  />
                </div>
                <button
                  type="button"
                  className="tool-star"
                  aria-label={'Favourite ' + title}
                  title={favourite ? 'Remove from favourites' : 'Add to favourites'}
                  aria-pressed={favourite}
                  onClick={() =>
                    saveStars(favourite ? stars.filter((i) => i !== id) : [...stars, id])
                  }
                >
                  <Star size={17} fill={favourite ? '#ffcb69' : 'none'} />
                </button>
              </div>
            </Fragment>
          )
        })}
      </div>
      <section className="dt-recent dt-panel">
        <div className="between">
          <h2>Recently used</h2>
          {recent.length > 0 && (
            <button type="button" className="textlink" onClick={clearRecent}>
              Clear recent
            </button>
          )}
        </div>
        {recent.length ? (
          <div className="dt-recent-list">
            {recent.slice(0, 4).map((id) => {
              const { icon: Icon, title } = card(id)
              return (
                <button
                  type="button"
                  key={id}
                  aria-label={'Reopen ' + title}
                  onClick={(event) => select(id, event.currentTarget)}
                >
                  <Icon size={17} />
                  {title}
                  <ArrowUpRight size={15} />
                </button>
              )
            })}
          </div>
        ) : (
          <p>Tools you open will appear here. Only tool names are saved on this device.</p>
        )}
      </section>
    </div>
  )
}
