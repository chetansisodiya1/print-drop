import type { PrintSelection } from '../pricing/pricing'
import type {
  Availability,
  DraftFile,
  Job,
  Member,
  PublicShop,
  StorageUsage,
  OrderFile,
  Shop,
  ShopAction,
  Summary,
  Tracking,
} from '../model'

export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}
export function message(error: unknown) {
  if (error instanceof DOMException && error.name === 'TimeoutError')
    return 'The connection timed out. Check your internet and try again.'
  if (error instanceof TypeError)
    return 'Can’t connect right now. Check your connection and try again.'
  return error instanceof Error && error.message
    ? error.message
    : 'Something went wrong. Please try again.'
}

export interface Submission {
  options: PrintSelection
  requestId: string
  files: DraftFile[]
  shop: Shop
  signal: AbortSignal
  report: (id: string, percent: number) => void
}
export interface DataSource {
  session(): Promise<Member | null>
  signOut(): Promise<void>
  publicShop(slug: string): Promise<PublicShop>
  availability(): Promise<Availability>
  storage(): Promise<StorageUsage>
  pauseStorage(paused: boolean): Promise<StorageUsage>
  submit(submission: Submission): Promise<{ trackingToken: string }>
  track(token: string): Promise<Tracking>
  cancel(token: string): Promise<Tracking>
  jobs(history?: boolean): Promise<Summary[]>
  job(id: string): Promise<Job>
  update(id: string, status: ShopAction, reason?: string): Promise<Job>
  document(id: string, file: OrderFile, signal?: AbortSignal): Promise<Blob>
  saveShop(shop: Shop, create: boolean): Promise<Shop>
}
