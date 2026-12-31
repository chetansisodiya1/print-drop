export { api } from './http'

// Cross-tab messages contain no order identifiers, tracking tokens or file data.
function openChannel() {
  try {
    return typeof BroadcastChannel === 'function' ? new BroadcastChannel('printdrop.refresh') : null
  } catch {
    return null
  }
}
const channel = openChannel()
const refresh = new EventTarget()
channel?.addEventListener('message', () => refresh.dispatchEvent(new Event('invalidate')))
export function notifyChange() {
  // Background tabs can lose their channel. A saved order must still open its receipt.
  try {
    channel?.postMessage('changed')
  } catch {
    /* Visible views also poll for updates. */
  }
  refresh.dispatchEvent(new Event('invalidate'))
}
export function subscribe(fn: () => void) {
  refresh.addEventListener('invalidate', fn)
  return () => refresh.removeEventListener('invalidate', fn)
}
