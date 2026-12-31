import { useMemo } from 'react'
import { request, type Revalidation } from '../api/http'
import type { Catalogue } from './model'

export const cataloguePoll = 5 * 60_000

// Keep only the current page's response in memory. Changing shops or unmounting clears it.
export function useCatalogueLoader<T = Catalogue>(path: string) {
  return useMemo(() => {
    const revalidate: Revalidation<T> = {}
    return () => request<T>(path, { revalidate })
  }, [path])
}
