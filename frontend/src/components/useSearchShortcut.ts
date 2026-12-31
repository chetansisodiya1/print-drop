import { useEffect, useRef } from 'react'

export const appleKeyboard = /Mac|iPhone|iPad|iPod/.test(navigator.platform)

export function useSearchShortcut() {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      const modifier = appleKeyboard
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
      if (
        !modifier ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== 'k'
      )
        return

      const field = input.current
      if (!field?.getClientRects().length || document.querySelector('dialog[open]')) return
      if (
        event.target !== field &&
        event.target instanceof Element &&
        event.target.closest('input, textarea, select, [contenteditable]')
      )
        return
      event.preventDefault()
      field.focus({ preventScroll: true })
      field.select()
      field.scrollIntoView({ block: 'nearest' })
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])

  return input
}
