import { api, notifyChange } from '../api'
import { request } from '../api/http'
import { RequestError } from '../api/types'
import { useResource } from '../api/useResource'

export type Access = {
  accountId: string
  name: string
  enrolled: boolean
  admin: boolean
  setupMode: '--local' | '--r2' | '--external-db' | null
  inviteUntil: string | null
  unlockedUntil: string | null
  serverTime: string
}

export type Page<T> = { items: T[]; page: number; total: number; size: number }
export type Settings = {
  maintenance: boolean
  registrationEnabled: boolean
  maxFiles: number
  maxFileMB: number
  revision: number
}
export type Day = { date: string; prints: number; applications: number; cash: number; upi: number }
export type Overview = {
  shops: number
  open: number
  suspended: number
  members: number
  admins: number
  settings: Settings
  today: Day
  days: Day[]
}
export type Breakdown = { status: string; count: number }
export type Activity = {
  days: Day[]
  prints: Breakdown[]
  applications: Breakdown[]
  shopName: string | null
}
export type ShopRow = {
  id: string
  name: string
  address: string
  slug: string
  acceptingOrders: boolean
  createdAt: string
  suspended: boolean
  uploadsPaused: boolean
  reservedBytes: number
  quotaMB: number | null
  revision: number
}
export type Detail = {
  shop: ShopRow
  owner: string
  members: number
  applications: number
  prints: number
  collected: number
}
export type Member = {
  id: string
  accountId: string
  joinedAt: string
  shopId: string
  shopName: string
  slug: string
  role: 'OWNER' | 'STAFF'
  blocked: boolean
  suspended: boolean
}
export type Admin = {
  accountId: string
  name: string
  adminSince: string | null
  lastUnlockedAt: string | null
  version: number
}
export type EventRow = {
  id: number
  actor: string
  actorName: string
  action: string
  target: string
  details: string
  at: string
}

// Keep credentials and elevated data in memory. Cross-tab notifications never contain account data.
export const accessChanged = new EventTarget()

export async function session(): Promise<Access | null> {
  if (!(await api.session())) return null
  return request<Access>('/admin/access')
}
export function security<T>(action: string, body?: unknown) {
  return request<T>('/admin/access/' + action, { method: 'POST', body })
}

async function adminRequest<T>(path: string, method?: 'PUT' | 'POST', body?: unknown) {
  try {
    return await request<T>('/admin/' + path, { method, body })
  } catch (error) {
    if (error instanceof RequestError && (error.status === 401 || error.status === 403))
      accessChanged.dispatchEvent(new Event('locked'))
    throw error
  }
}

export function useAdminData<T>(path: string, poll = 0) {
  return useResource('admin/' + path, () => adminRequest<T>(path), poll)
}

export const checkAccount = (accountId: string) =>
  adminRequest<Admin>('admins/check', 'POST', { accountId })

export async function change(path: string, body: unknown) {
  await adminRequest<void>(path, 'PUT', body)
  notifyChange()
}
