import { appleKeyboard, useSearchShortcut } from '../components/useSearchShortcut'
import { Search } from 'lucide-react'

export function QueueSearch({
  value,
  onChange,
  applications = false,
  forms = false,
  history = false,
}: {
  value: string
  onChange: (value: string) => void
  applications?: boolean
  forms?: boolean
  history?: boolean
}) {
  const input = useSearchShortcut()
  return (
    <label className={forms ? 'search form-search' : 'search'}>
      <Search size={17} />
      <input
        ref={input}
        type="search"
        aria-label={
          forms
            ? 'Search forms'
            : applications
              ? 'Search applications'
              : history
                ? 'Search by order code'
                : 'Search by order code or file name'
        }
        aria-keyshortcuts={appleKeyboard ? 'Meta+K' : 'Control+K'}
        placeholder={
          forms
            ? 'Search jobs or scholarships'
            : applications
              ? 'Search applications'
              : history
                ? 'Search order code'
                : 'Search order or file'
        }
        title={applications ? 'Search by code, form, post or status' : undefined}
        spellCheck={false}
        autoCapitalize={history ? 'characters' : 'none'}
        autoComplete="off"
        maxLength={history ? 32 : 100}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <kbd aria-hidden="true">{appleKeyboard ? '⌘ K' : 'Ctrl K'}</kbd>
    </label>
  )
}
