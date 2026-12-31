import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribe } from './index'

interface State<T> {
  key: string
  value?: T
  error?: unknown
  pending: boolean
}

export function useResource<T>(
  key: string,
  loader: () => Promise<T>,
  poll: boolean | number = false,
) {
  const [state, setState] = useState<State<T>>({ key, pending: true })
  const generation = useRef(0)
  const loading = useRef(false)
  const load = useRef(loader)
  useEffect(() => {
    load.current = loader
  })
  const reload = useCallback(async () => {
    const ticket = ++generation.current
    loading.current = true
    setState((old) => (old.key === key ? { ...old, pending: true } : { key, pending: true }))
    try {
      const value = await load.current()
      if (ticket === generation.current) setState({ key, pending: false, value })
    } catch (error) {
      if (ticket === generation.current)
        setState((old) => ({
          key,
          pending: false,
          value: old.key === key ? old.value : undefined,
          error,
        }))
    } finally {
      if (ticket === generation.current) loading.current = false
    }
  }, [key])
  const set = useCallback(
    (value: T) => {
      generation.current++
      loading.current = false
      setState({ key, pending: false, value })
    },
    [key],
  )
  useEffect(() => {
    void reload()
    const update = () => {
      if (!document.hidden) void reload()
    }
    const stop = subscribe(update)
    // A slow response must be allowed to finish before the next timed refresh.
    const interval = poll
      ? window.setInterval(
          () => {
            if (!loading.current) update()
          },
          typeof poll === 'number' ? poll : 10_000,
        )
      : undefined
    window.addEventListener('online', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      generation.current++
      stop()
      window.clearInterval(interval)
      window.removeEventListener('online', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [reload, poll])
  const active =
    key === state.key ? state : { key, pending: true, value: undefined, error: undefined }
  return { ...active, reload, set }
}
