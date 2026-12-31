import { useEffect } from 'react'
import { useOutletContext } from 'react-router'
import type { Availability, Member, Shop, ShopLink, StorageUsage } from '../model'
import type { useResource } from '../api/useResource'

export type OpenQueue = { name: 'prints' | 'forms'; size: number }
export interface ShopContext {
  fileQuery: string
  setFileQuery: (query: string) => void
  setOpenQueue: (current?: OpenQueue) => void
  shop: Shop
  member: Member
  storage: ReturnType<typeof useResource<StorageUsage | Availability | null>>
  link: ShopLink
  showPoster: () => void
  saved: (shop: Shop) => void
}
export const useShop = () => useOutletContext<ShopContext>()

// The open queue is refreshed more often than the other navigation counters.
// Use its unfiltered size so the sidebar agrees with a manual refresh too.
export function useQueueCount(name: OpenQueue['name'], size?: number) {
  const { setOpenQueue } = useShop()
  useEffect(() => {
    if (size === undefined) return
    setOpenQueue({ name, size })
    return () => setOpenQueue()
  }, [name, size, setOpenQueue])
}
