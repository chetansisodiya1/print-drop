import { prepareFile } from '../customer/documents'
import { instructions } from '../model'
import { request, signedBlob, upload, type UploadPlan } from './http'

export type Purpose = 'FORM' | 'QR' | 'SCAN' | 'ACK'
export interface Claim {
  id: string
  token: string
}

export async function uploadAsset(
  file: File,
  purpose: Purpose,
  slug?: string,
  signal?: AbortSignal,
  progress?: (percent: number) => void,
): Promise<Claim> {
  const imageOnly = purpose === 'QR'
  signal?.throwIfAborted()
  const source = await prepareFile(file, {
    sizes: ['A4'],
    colour: true,
    maxFileMB: imageOnly ? 5 : 20,
  })
  if (imageOnly && source.contentType === 'application/pdf')
    throw new Error('Choose a JPG or PNG image.')
  const path = slug ? '/public/assets/shops/' + encodeURIComponent(slug) : '/shop/assets'
  const plan = await request<UploadPlan>(path, {
    method: 'POST',
    body: { purpose, file: instructions(source) },
    signal,
  })
  const target = plan.uploads[0]
  if (!target || target.fileId !== source.id)
    throw new Error('The upload link is unavailable. Please retry.')
  await upload(
    target,
    file.slice(0, file.size, source.contentType),
    signal ?? new AbortController().signal,
    (value) => progress?.(Math.min(99, value)),
  )
  const claim = { id: plan.jobId, token: plan.uploadToken }
  await request<void>('/public/assets/verify', {
    method: 'POST',
    body: claim,
    signal,
    timeoutMs: 90_000,
  })
  progress?.(100)
  return claim
}

export async function downloadAsset(path: string, signal?: AbortSignal): Promise<Blob> {
  const { url } = await request<{ url: string }>(path, { method: 'POST', signal })
  return signedBlob(url, signal)
}

export async function shareScan(file: File): Promise<{ token: string; expiresAt: string }> {
  const claim = await uploadAsset(file, 'SCAN')
  return request('/shop/scans', { method: 'POST', body: claim })
}
