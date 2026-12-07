"use client"

import { useSyncExternalStore } from "react"

const subscribe = () => () => {}

/**
 * False during server rendering and before hydration. Auth forms keep their submit button disabled until
 * then: a native submit before React takes over would send the fields without the app's handler.
 */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
}
