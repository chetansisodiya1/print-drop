import type { Media, Shop } from '../model'
import type { PaymentReceipt } from '../payments/PaymentPanel'

export const labels = {
  DOB: 'Date of birth',
  QUALIFICATION: 'Qualification',
  CATEGORY: 'Category',
  STATE: 'State',
  DISTRICT: 'District',
  PHONE: 'Mobile number',
  EMAIL: 'Email address',
  CENTRE: 'Preferred exam centre',
  ADDRESS: 'Address',
  PARENT: 'Parent’s name',
  GENDER: 'Gender',
  APPLICATION_TYPE: 'Application type',
  COURSE: 'Course',
  DISABILITY: 'Disability',
  RESIDENCY: 'Residence',
  VEHICLE: 'Vehicle type',
} as const

export type Key = keyof typeof labels
export type Answers = Partial<Record<Key, string>>
type Condition = { field: Key; value: string } | null
export type Question = { key: Key; required: boolean; choices: string[]; when: Condition }
export type Format = 'PDF' | 'JPG' | 'PNG'
export type Slot = {
  slot: string
  label: string
  formats: Format[]
  need: 'REQUIRED' | 'OPTIONAL' | 'VERIFY'
  maxKB: number | null
  hint: string | null
  when: Condition
  templateUrl?: string | null
}
export interface Definition {
  id: string
  kind: 'VACANCY' | 'SCHOLARSHIP' | 'SERVICE'
  region: Region
  name: string
  department: string
  post: string | null
  noticeNumber: string | null
  qualification: string
  instructions: string
  source: string
  apply: string
  verifiedOn: string
  opensAt: string | null
  closesAt: string | null
  informationOnly: boolean
  portalFee: number | null
  feesNote: string
  fields: Question[]
  documents: Slot[]
}
export interface Listing {
  form: Definition
  version: string
  window: 'UPCOMING' | 'OPEN' | 'CLOSED' | 'INFORMATION'
  published: boolean
  shopManaged: boolean
  automaticSource: string | null
  paused: boolean
  followsDates: boolean
  attribution: Attribution | null
}
export type Attribution = {
  source: 'STUDENT_JOB_FIND' | 'FREE_JOB_ALERT' | 'SCHOLAR_KHOJ'
  article: string
  areas: Region[]
  levels: string[]
  posts: number | null
  amount: string | null
  noticePdf: string | null
  upcoming: boolean
  renewable: boolean | null
  dateExtended: boolean
}
export type Card = Pick<
  Definition,
  'id' | 'name' | 'post' | 'department' | 'qualification' | 'region' | 'opensAt' | 'closesAt'
> &
  Pick<Listing, 'window' | 'paused'> & {
    kind: 'VACANCY' | 'SCHOLARSHIP'
    publisher: string | null
    posts: number | null
    reference: string | null
    areas: Region[]
    levels: string[]
    checklist: boolean
    informationOnly: boolean
    paper: boolean
    citation: string | null
  }
export type Directory = {
  entries: Card[]
  refreshing: boolean
  partial: boolean
}
export type FormPage = Pick<Catalogue, 'formFee' | 'pricingVersion'> & { listing: Listing }
export type Updates = {
  enabled: boolean
  sources: {
    label: string
    checkedAt: string | null
    nextCheck: string | null
    stale: boolean
    stopped: 'PAYMENT' | 'ACCESS' | 'TERMS' | 'REDIRECT' | null
    leadsOnly: boolean
  }[]
}
export type Catalogue = {
  entries: Listing[]
  formFee: number
  pricingVersion: number
  updates: Updates | null
}
export const noticeOnly = (form: Definition) =>
  form.kind === 'VACANCY' && form.informationOnly && !form.documents.length
export const statuses = {
  NEW: 'New request',
  CHECKING: 'Checking documents',
  NEEDS_DOCUMENT: 'Document requested',
  PREPARED: 'Form prepared',
  REVIEW: 'Customer review',
  APPROVED: 'Customer approved',
  SUBMITTED: 'Submitted to portal',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
} as const
export type Status = keyof typeof statuses
export const isClosed = (s: Status) => ['COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED'].includes(s)
export const canDecline = (s: Status) =>
  ['NEW', 'CHECKING', 'NEEDS_DOCUMENT', 'PREPARED', 'REVIEW'].includes(s)
export type Summary = {
  id: string
  code: string
  applicant: string | null
  form: string
  post: string | null
  deadline: string | null
  status: Status
  documents: number
  changedAt: string
  createdAt: string
  cleanupAt: string | null
}
export interface Details {
  applicant: string | null
  answers: Answers
  notes: string | null
  requestedSlot: string | null
  message: string | null
  reference: string | null
  originalName: string | null
  originalAnswers: Answers
}
export interface Fees {
  portal: number
  portalPaid: boolean
  shop: number
  extras: number
  extrasNote: string | null
}
export type FileNote = {
  slot: string
  name: string
  contentType: Media
  sizeBytes: number
  pageCount: number
}
export interface View {
  id: string | null
  maxFileMB: number
  shop: Pick<Shop, 'name' | 'address' | 'slug'>
  code: string
  form: Definition
  status: Status
  details: Details | null
  documents: FileNote[]
  fees: Fees
  payable: number
  events: { status: Status; at: string; actor: 'SHOP' | 'CUSTOMER' | 'SYSTEM' }[]
  createdAt: string
  changedAt: string
  cleanupAt: string | null
  clearedAt: string | null
  acknowledgement: boolean
  payment: PaymentReceipt | null
}

export const matches = (condition: Condition, answers: Answers) =>
  !condition || answers[condition.field] === condition.value

export function checklist(form: Definition, answers: Answers) {
  return form.documents.filter((doc) => matches(doc.when, answers))
}
export const regions = {
  CENTRAL: 'All India',
  AN: 'Andaman and Nicobar Islands',
  AP: 'Andhra Pradesh',
  AR: 'Arunachal Pradesh',
  AS: 'Assam',
  BR: 'Bihar',
  CH: 'Chandigarh',
  CG: 'Chhattisgarh',
  DN: 'Dadra and Nagar Haveli and Daman and Diu',
  DL: 'Delhi',
  GA: 'Goa',
  GJ: 'Gujarat',
  HR: 'Haryana',
  HP: 'Himachal Pradesh',
  JK: 'Jammu and Kashmir',
  JH: 'Jharkhand',
  KA: 'Karnataka',
  KL: 'Kerala',
  LA: 'Ladakh',
  LD: 'Lakshadweep',
  MP: 'Madhya Pradesh',
  MH: 'Maharashtra',
  MN: 'Manipur',
  ML: 'Meghalaya',
  MZ: 'Mizoram',
  NL: 'Nagaland',
  OD: 'Odisha',
  PY: 'Puducherry',
  PB: 'Punjab',
  RJ: 'Rajasthan',
  SK: 'Sikkim',
  TN: 'Tamil Nadu',
  TS: 'Telangana',
  TR: 'Tripura',
  UP: 'Uttar Pradesh',
  UK: 'Uttarakhand',
  WB: 'West Bengal',
  OTHER: 'See notice',
} as const
export type Region = keyof typeof regions
export const paperForm = (form: Definition) =>
  form.informationOnly && (/\.pdf#page=\d+$/i.test(form.apply) || /\.docx?$/i.test(form.apply))
export const needs = { REQUIRED: 'Required', OPTIONAL: 'Optional', VERIFY: 'Verify later' }
export const formats: Record<Format, Media> = {
  PDF: 'application/pdf',
  JPG: 'image/jpeg',
  PNG: 'image/png',
}
export const limitKB = (doc: Slot, shopMB: number) => Math.min(doc.maxKB ?? 20480, shopMB * 1024)

const india = { timeZone: 'Asia/Kolkata' }
const stamp = new Intl.DateTimeFormat('en-IN', {
  ...india,
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})
const date = new Intl.DateTimeFormat('en-IN', {
  ...india,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const isoDay = new Intl.DateTimeFormat('sv-SE', {
  ...india,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
export const day = (value: string | number) => isoDay.format(new Date(value))
export const calendar = (value: string) => date.format(new Date(value))
export const dateTime = (value: string) => stamp.format(new Date(value)) + ' IST'
export const passed = (at: string | null, now: number) => !!at && Date.parse(at) <= now
export const payable = (fees: Fees) => fees.shop + fees.extras + (fees.portalPaid ? 0 : fees.portal)
export const applicationPath = (token: string) => '/application/' + encodeURIComponent(token)
export const publicPath = (slug: string) => '/public/shops/' + encodeURIComponent(slug)
export const queuePath = '/dashboard/applications'
export const apiQueue = '/shop/applications'
