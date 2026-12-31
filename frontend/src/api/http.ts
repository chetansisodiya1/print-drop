import {
  instructions,
  type Job,
  type Availability,
  type Member,
  type PublicShop,
  type StorageUsage,
  type Shop,
  type Summary,
  type Tracking,
} from '../model'
import { RequestError, type DataSource } from './types'

const enc = encodeURIComponent
let csrfToken: string | undefined
export type Revalidation<T> = { etag?: string; value?: T }
type RequestOptions<T> = {
  method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
  key?: string
  timeoutMs?: number
  revalidate?: Revalidation<T>
}
export async function request<T>(path: string, options: RequestOptions<T> = {}): Promise<T> {
  const { method = 'GET', body, signal, key } = options
  const headers = new Headers({ Accept: 'application/json' })
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  if (method !== 'GET' && csrfToken) headers.set('X-CSRF-Token', csrfToken)
  if (key) headers.set('Idempotency-Key', key)
  const cached = method === 'GET' ? options.revalidate : undefined
  const previous = cached?.value
  if (cached?.etag && previous !== undefined) headers.set('If-None-Match', cached.etag)
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 25_000)
  const r = await fetch('/api' + path, {
    method,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (r.status === 304 && previous !== undefined) return previous
  const isJson = r.headers.get('content-type')?.includes('json')
  if (!r.ok) {
    const data = isJson ? await r.json().catch(() => null) : null
    const fallback: Record<number, string> = {
      401: 'Your session ended. Sign in again.',
      403: 'You don’t have access to this shop.',
      404: 'This page is unavailable. Check the link and try again.',
      409: 'The order or shop has changed. Refresh and check its latest details.',
      410: 'This link has expired.',
      413: 'This file is larger than the shop allows.',
      429: 'Too many requests. Wait a moment and try again.',
    }
    throw new RequestError(
      (typeof data?.message === 'string' && r.status < 500 && data.message) ||
        fallback[r.status] ||
        'PrintDrop could not complete your request. Please try again.',
      r.status,
    )
  }
  if (r.status === 204) return undefined as T
  if (!isJson) throw new RequestError('Couldn’t reach the print service. Please try again.', 503)
  const value: T = await r.json()
  if (cached) {
    cached.etag = r.headers.get('ETag') ?? undefined
    cached.value = value
  }
  return value
}

interface Target {
  fileId: string
  url: string
  headers?: Record<string, string>
}
export interface UploadPlan {
  jobId: string
  uploadToken: string
  uploads: Target[]
}
function storageUrl(s: string) {
  const url = new URL(s, location.origin)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    (url.protocol === 'http:' && location.protocol === 'https:')
  )
    throw new Error('A file link is unavailable. Please try again.')
  return url.href
}
// Use the storage provider’s signed headers only. Never forward the app’s session or CSRF header.
export function upload(
  target: Target,
  blob: Blob,
  signal: AbortSignal,
  progress: (pct: number) => void,
) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', storageUrl(target.url))
    xhr.timeout = 180_000
    const abort = () => xhr.abort()
    Object.entries(target.headers || {}).forEach(([k, v]) => xhr.setRequestHeader(k, v))
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(Math.min(99, Math.floor((100 * e.loaded) / e.total)))
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        progress(100)
        resolve()
      } else reject(new Error('The upload link is no longer available. Retry to get a new one.'))
    }
    xhr.ontimeout = xhr.onerror = () =>
      reject(new Error('Upload interrupted. Check your connection and try again.'))
    xhr.onabort = () => reject(new DOMException('Upload stopped.', 'AbortError'))
    xhr.onloadend = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    xhr.send(blob)
  })
}

export async function signedBlob(url: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(90_000)
  const response = await fetch(storageUrl(url), {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok)
    throw new RequestError('Couldn’t open that file. Try again to renew access.', response.status)
  return response.blob()
}

export const api: DataSource = {
  async session() {
    try {
      const result = await request<{ member: Member | null; csrfToken?: string }>('/session')
      csrfToken = result.csrfToken
      return result.member
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) {
        csrfToken = undefined
        return null
      }
      throw error
    }
  },
  async signOut() {
    await request('/logout', { method: 'POST' })
    csrfToken = undefined
  },
  publicShop: (slug) => request<PublicShop>('/public/shops/' + enc(slug)),
  availability: () => request<Availability>('/shop/availability'),
  storage: () => request<StorageUsage>('/shop/storage'),
  pauseStorage: (paused) =>
    request<StorageUsage>('/shop/storage/pause', { method: 'PUT', body: { paused } }),
  async submit({ shop, files, requestId, signal, report, options }) {
    const plan = await request<UploadPlan>(`/public/shops/${enc(shop.slug)}/jobs`, {
      method: 'POST',
      body: { files: files.map(instructions), options },
      key: requestId,
      signal,
    })
    for (const file of files) {
      const target = plan.uploads.find((t) => t.fileId === file.id)
      // A resumed plan only includes missing objects.
      if (!target) {
        report(file.id, 100)
        continue
      }
      report(file.id, 0)
      await upload(target, file.file.slice(0, file.sizeBytes, file.contentType), signal, (p) =>
        report(file.id, p),
      )
    }
    return request<{ trackingToken: string }>(`/public/jobs/${enc(plan.jobId)}/complete-upload`, {
      method: 'POST',
      signal,
      body: { uploadToken: plan.uploadToken },
      key: requestId + '-complete',
      // A large order may need five private reads and content scans before submission.
      timeoutMs: 180_000,
    })
  },
  track: (token) => request<Tracking>('/public/track/' + enc(token)),
  cancel: (token) =>
    request<Tracking>('/public/track/' + enc(token) + '/cancel', { method: 'POST' }),
  jobs: (history) => request<Summary[]>('/shop/jobs?view=' + (history ? 'HISTORY' : 'ACTIVE')),
  job: (id) => request<Job>('/shop/jobs/' + enc(id)),
  update: (id, status, reason) =>
    request<Job>('/shop/jobs/' + enc(id) + '/status', {
      method: 'PATCH',
      body: { status, reason },
    }),
  async document(id, file, signal) {
    const { url } = await request<{ url: string }>(
      `/shop/jobs/${enc(id)}/files/${enc(file.id)}/download-link`,
      { method: 'POST', signal },
    )
    return signedBlob(url, signal)
  },
  saveShop: (shop, create) =>
    request<Shop>('/shop', { method: create ? 'POST' : 'PUT', body: shop }),
}

// Only an explicit click in the signed-in tool reaches this route. The binary
// body omits the local filename and never uses an order or storage upload URL.
export async function convertOffice(
  file: File,
  format: 'docx' | 'xlsx' | 'pptx',
  fitColumns: boolean,
  signal: AbortSignal,
) {
  if (!csrfToken) throw new RequestError('Your session ended. Sign in again.', 401)
  const query = new URLSearchParams({ format, fitColumns: String(fitColumns) })
  const timeout = AbortSignal.timeout(90_000)
  const response = await fetch('/api/shop/tools/office-pdf?' + query, {
    method: 'POST',
    headers: {
      Accept: 'application/pdf, application/json',
      'Content-Type': 'application/octet-stream',
      'X-CSRF-Token': csrfToken,
    },
    body: file,
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.any([signal, timeout]),
  })
  const contentType = response.headers.get('Content-Type')?.split(';')[0]
  if (response.ok && contentType === 'application/pdf') return response.blob()
  const error = contentType === 'application/json' ? await response.json().catch(() => null) : null
  const status = response.status
  const fallback: Record<number, string> = {
    401: 'Your session ended. Sign in again.',
    403: 'Refresh the page and sign in to your shop again.',
    413: 'Use a smaller Office file. Both the original and the PDF must fit within 20 MB.',
    429: 'The converter is busy. Please try again in a moment.',
    504: 'Conversion took too long. Try a smaller file.',
  }
  throw new RequestError(
    (status < 500 && typeof error?.message === 'string' && error.message) ||
      fallback[status] ||
      'Office conversion is unavailable. Try again or use Office to Printable Text for a local text copy.',
    status,
  )
}
