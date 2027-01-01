import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
type Status = 'pending' | 'slow' | 'failed' | 'ready'

// Cache a successful import across instances. A late response can warm
// the cache but cannot reopen a tool or restore a previous selection.
export function deferred<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: (state: Status, retry: () => void, props: P) => ReactNode,
) {
  let ready: ComponentType<P> | undefined
  return function OnDemand(props: P) {
    const [version, retry] = useState(0)
    const [state, setState] = useState<Status>(ready ? 'ready' : 'pending')
    useEffect(() => {
      if (ready) {
        setState('ready')
        return
      }
      let active = true
      const wait = window.setTimeout(() => setState('slow'), 300)
      load()
        .then(
          (component) => {
            ready = component
            if (active) setState('ready')
          },
          () => {
            if (active) setState('failed')
          },
        )
        .finally(() => clearTimeout(wait))
      return () => {
        active = false
        clearTimeout(wait)
      }
    }, [version])
    const Panel = ready
    if (Panel) return <Panel {...props} />
    return fallback(
      state,
      () => {
        setState('pending')
        retry((v) => v + 1)
      },
      props,
    )
  }
}
