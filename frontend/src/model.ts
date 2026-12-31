import type { Pricing, Quote, Service } from './pricing/pricing'
import type { PaymentReceipt } from './payments/PaymentPanel'
export const paperSizes = ['A4', 'A3', 'A5', 'Letter'] as const
export type Paper = (typeof paperSizes)[number]

export interface Shop {
  slug: string
  name: string
  address: string
  open: boolean
  sizes: Paper[]
  colour: boolean
  duplex: boolean
  maxFiles: number
  maxFileMB: number
}

export interface PublicShop extends Shop {
  pricing: Pricing
  uploadsPaused: boolean
}

export interface StorageMeter {
  percent: number
  limit: number
  used?: number
}
export interface Availability {
  uploadsPaused: boolean
  readsPaused: boolean
}
export interface StorageUsage extends Availability {
  bytes: StorageMeter
  classA: StorageMeter
  classB: StorageMeter
  resetsAt: string
  manualPause: boolean
  configuredPause: boolean
  canManage: boolean
  provider: 'LOCAL' | 'R2' | 'S3'
  accountId: string
}

export interface Member {
  name: string
  restriction?: string | null
  intake?: { registrationOpen: boolean; maxFiles: number; maxFileMB: number }
  role: 'OWNER' | 'STAFF'
  shop: Shop | null
  shopOrigin: string | null
}

export const statuses = {
  SUBMITTED: 'Submitted',
  ACCEPTED: 'Accepted',
  PRINTING: 'Printing',
  READY_FOR_PICKUP: 'Ready for pickup',
  COLLECTED: 'Collected',
  CANCELLED: 'Cancelled',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
} as const
export type Status = keyof typeof statuses
export type ShopAction = Extract<
  Status,
  'ACCEPTED' | 'PRINTING' | 'READY_FOR_PICKUP' | 'COLLECTED' | 'REJECTED'
>
export const lifecycle: Status[] = [
  'SUBMITTED',
  'ACCEPTED',
  'PRINTING',
  'READY_FOR_PICKUP',
  'COLLECTED',
]
export const deletionNotice =
  'Orders expire after 2 hours without a status change. Files are due for deletion at expiry, 1 hour after collection or 30 minutes after cancellation or rejection.'

export function closedFileNotice(record: Job | Tracking) {
  if (record.deletedAt)
    return `Files were removed on ${shortDate(record.deletedAt)} at ${clockTime(record.deletedAt)}.`
  if (record.status === 'EXPIRED')
    return 'Files were scheduled for deletion when the order expired.'
  if (record.status === 'COLLECTED')
    return 'Files are scheduled for deletion 1 hour after collection.'
  return 'Files are scheduled for deletion 30 minutes after the order closes.'
}

export function deadlineNotice(record: Receipt) {
  if (!record.expiresAt) return ''
  const at = shortDate(record.expiresAt) + ' at ' + clockTime(record.expiresAt)
  return record.status === 'READY_FOR_PICKUP'
    ? `Pickup closes on ${at}.`
    : `Order expires on ${at} unless the status changes.`
}

export const uploadsUnavailable = 'Uploads are temporarily unavailable. Please try again later.'
export const filters = {
  new: 'New orders',
  progress: 'In progress',
  pickups: 'Ready for pickup',
} as const
export type ActiveFilter = keyof typeof filters
export function groupOf(status: Status): ActiveFilter | 'history' {
  if (status === 'SUBMITTED') return 'new'
  if (status === 'ACCEPTED' || status === 'PRINTING') return 'progress'
  if (status === 'READY_FOR_PICKUP') return 'pickups'
  return 'history'
}
export const printable = (s: Status) => s === 'ACCEPTED' || s === 'PRINTING'

export const formats = ['application/pdf', 'image/jpeg', 'image/png'] as const
export type Media = (typeof formats)[number]
export interface OrderFile {
  id: string
  name: string
  sizeBytes: number
  contentType: Media
  pageCount: number
  copies: number
  pageRange: string
  paperSize: Paper
  colorMode: 'BLACK_AND_WHITE' | 'COLOUR'
  sides: 'SINGLE' | 'DOUBLE'
}

export interface DraftFile extends OrderFile {
  extras?: Service[]
  file: File
  custom: boolean
  thumbnail?: string
}
export interface StatusEvent {
  status: Status
  at: string
}
export interface Receipt {
  quote?: Quote
  payment?: PaymentReceipt
  code: string
  status: Status
  createdAt: string
  events: StatusEvent[]
  reason?: string
  expiresAt?: string
}
export interface Tracking extends Receipt {
  deletedAt?: string
  shop: Pick<Shop, 'name' | 'address' | 'slug'>
}
export interface Job extends Receipt {
  contact?: string
  id: string
  files: OrderFile[]
  deletedAt?: string
}
export interface Summary extends Receipt {
  id: string
  fileCount: number
  fileNames?: string[]
  flags?: {
    urgent: boolean
    awaitingApproval: boolean
    readyAt: string | null
    total: number | null
    method: string | null
    services?: string[]
  }
}
export const MB = 1024 * 1024
export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`
export const copies = (n: number) => (n === 1 ? '1 copy' : n + ' copies')
export function bytes(n: number) {
  if (n < 1024) return n + ' B'
  if (n < MB) return Math.ceil(n / 1024) + ' KB'
  return +(n / MB).toFixed(1) + ' MB'
}
export function fileMeta(f: OrderFile) {
  return (
    bytes(f.sizeBytes) +
    ' · ' +
    (f.contentType === 'application/pdf'
      ? plural(f.pageCount, 'page')
      : f.contentType === 'image/png'
        ? 'PNG'
        : 'JPG')
  )
}
export function fileOptions(f: OrderFile) {
  return [
    copies(f.copies),
    f.contentType === 'application/pdf' ? (f.pageRange ? 'Pages ' + f.pageRange : 'All pages') : '',
    f.paperSize,
    f.colorMode === 'COLOUR' ? 'Colour' : 'B&W',
    f.sides === 'DOUBLE' ? 'Double-sided' : 'Single-sided',
  ]
    .filter(Boolean)
    .join(' · ')
}

// Keep ranges compact while editing, and use the same parser when preparing a print.
type PageRange = [first: number, last: number]

function parseRanges(input: string, count: number): PageRange[] | string {
  if (!input.trim()) return 'Enter one or more page numbers.'
  const ranges: PageRange[] = []
  for (const token of input.split(',')) {
    const m = token.trim().match(/^([1-9]\d*)(?:\s*[-–]\s*([1-9]\d*))?$/)
    if (!m) return 'Use commas for separate pages and a dash for a range.'
    const from = Number(m[1]),
      to = Number(m[2] || m[1])
    if (to < from) return 'Put the lower page number first.'
    if (to > count)
      return `This PDF has ${plural(count, 'page')}. Select pages between 1 and ${count}.`
    if (ranges.some(([a, b]) => from <= b && to >= a))
      return 'Each page can appear only once. Change Copies for extra sets.'
    ranges.push([from, to])
  }
  return ranges
}

export function pageError(input: string, count: number) {
  const result = parseRanges(input, count)
  return typeof result === 'string' ? result : ''
}

export function printPlan(file: OrderFile) {
  const { pageRange, pageCount, copies, sides, contentType, paperSize, colorMode } = file
  if (
    !Number.isSafeInteger(pageCount) ||
    pageCount < 1 ||
    !Number.isInteger(copies) ||
    copies < 1 ||
    copies > 99 ||
    !formats.includes(contentType) ||
    !paperSizes.includes(paperSize) ||
    typeof pageRange !== 'string' ||
    (contentType !== 'application/pdf' && (pageCount !== 1 || pageRange)) ||
    (sides !== 'SINGLE' && sides !== 'DOUBLE') ||
    (colorMode !== 'BLACK_AND_WHITE' && colorMode !== 'COLOUR')
  )
    return null
  const ranges: PageRange[] | string = pageRange
    ? parseRanges(pageRange, pageCount)
    : [[1, pageCount]]
  if (typeof ranges === 'string') return null
  const perCopy = ranges.reduce((total, [start, end]) => total + end - start + 1, 0)
  const pages = perCopy * copies
  const duplex = sides === 'DOUBLE'
  // A blank back between odd-length duplex sets keeps each copy on its own sheets.
  const blankBacks = duplex && perCopy % 2 ? copies - 1 : 0
  if (!Number.isSafeInteger(pages + blankBacks)) return null
  const sheets = duplex ? Math.ceil(perCopy / 2) * copies : pages
  return { ranges, perCopy, pages, sheets, blankBacks, previewPages: pages + blankBacks }
}

export type PrintPlan = NonNullable<ReturnType<typeof printPlan>>

// Count printed pages, not physical sheets. Duplex can put two pages on a sheet.
export function printedPages(files: OrderFile[]) {
  let total = 0
  for (const file of files) {
    const plan = printPlan(file)
    if (!plan) return null
    total += plan.pages
  }
  return total
}

export function instructions(f: DraftFile): OrderFile {
  return {
    id: f.id,
    name: f.name,
    sizeBytes: f.sizeBytes,
    contentType: f.contentType,
    pageCount: f.pageCount,
    copies: f.copies,
    pageRange:
      f.custom && f.contentType === 'application/pdf'
        ? f.pageRange.replace(/\s/g, '').replaceAll('–', '-')
        : '',
    paperSize: f.paperSize,
    colorMode: f.colorMode,
    sides: f.sides,
  }
}
export function fileError(f: OrderFile, shop: Shop) {
  if (!formats.includes(f.contentType)) return 'Choose a PDF, JPG or PNG.'
  if (f.sizeBytes < 1 || f.sizeBytes > shop.maxFileMB * MB)
    return `Choose a file up to ${shop.maxFileMB} MB.`
  if (!Number.isInteger(f.copies) || f.copies < 1 || f.copies > 99)
    return 'Choose between 1 and 99 copies.'
  if (
    !shop.sizes.includes(f.paperSize) ||
    (!shop.colour && f.colorMode === 'COLOUR') ||
    (!shop.duplex && f.sides === 'DOUBLE')
  )
    return 'Open this file to update the options the shop no longer offers.'
  if (f.contentType === 'application/pdf' && f.pageRange) return pageError(f.pageRange, f.pageCount)
  return ''
}
export function orderError(files: DraftFile[], shop: PublicShop): string {
  if (shop.uploadsPaused) return uploadsUnavailable
  if (!shop.open) return 'This shop has paused new orders. Try again when it reopens.'
  if (files.length < 1) return 'Choose at least one file.'
  if (files.length > shop.maxFiles)
    return `You can send up to ${plural(shop.maxFiles, 'file')} per order.`
  for (const f of files) {
    const problem =
      (f.custom && pageError(f.pageRange, f.pageCount)) || fileError(instructions(f), shop)
    if (problem) return f.name + ' — ' + problem
  }
  return ''
}
export function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}
export function clockTime(date: string) {
  return new Date(date).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}
export function shortDate(date: string) {
  return new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}
export function received(date: string, full = false) {
  const today = new Date(date).toDateString() === new Date().toDateString()
  return today ? clockTime(date) : shortDate(date) + (full ? ' · ' + clockTime(date) : '')
}
export function slugify(name: string) {
  return name
    .trim()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 55)
    .replace(/^-|-$/g, '')
}
export const shopPath = (slug: string) => '/shop/' + encodeURIComponent(slug)
export const trackingPath = (token: string) => '/track/' + encodeURIComponent(token)
export const orderPath = (id: string) => '/dashboard/orders/' + encodeURIComponent(id)

// Keep the local page usable on this computer. Only a server-provided origin
// can turn a shop path into a link for a customer on another device.
export function shopLink(slug: string, origin: string | null) {
  const path = shopPath(slug)
  const publicUrl = origin ? origin + path : null
  return { href: publicUrl ?? path, publicUrl }
}
export type ShopLink = ReturnType<typeof shopLink>
