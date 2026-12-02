import { queueNotification } from '../DatabaseQueue'
import type { DatabaseQueue } from '../DatabaseQueue'
import { HybridNitroSQLite } from '../nitro'
import type {
  DatabaseChangeListener,
  DatabaseChangeSubscription,
} from '../types'

// Both hosts provide a timer, but NitroUI compiles without ambient timer types.
declare function setTimeout(callback: () => void, delay: number): void

/** Change listeners of one managed connection. */
export interface ChangeListeners {
  /** Register a listener and enable native change reporting for the first one. */
  add(listener: DatabaseChangeListener): DatabaseChangeSubscription
  /** Drop all listeners after the native connection closed, which removed its handler. */
  clear(): void
}

/**
 * Track the change listeners of one connection. The native handler is set only
 * while at least one listener is registered, so SQLite records no changes otherwise.
 * @param connectionId Name or ID of the native connection.
 * @param queue Managed connection queue used to deliver notifications in order.
 */
export function createChangeListeners(
  connectionId: string,
  queue: DatabaseQueue,
): ChangeListeners {
  let listeners: Set<DatabaseChangeListener> | undefined

  return {
    add(listener) {
      // Wrap so that adding the same function twice creates two subscriptions.
      const entry: DatabaseChangeListener = (changes) => listener(changes)
      if (listeners === undefined) {
        // A callback already posted by native code still owns the old set.
        const current = new Set<DatabaseChangeListener>()
        HybridNitroSQLite.setChangeHandler(connectionId, (changes) => {
          if (current.size === 0) return
          const snapshot = [...current]
          queueNotification(queue, () => {
            for (const registered of snapshot) {
              if (!current.has(registered)) continue
              try {
                registered(changes)
              } catch (error) {
                // Report the error without skipping the remaining listeners.
                setTimeout(() => {
                  throw error
                }, 0)
              }
            }
          })
        })
        listeners = current
      }
      listeners.add(entry)

      return {
        remove() {
          if (listeners?.delete(entry) && listeners.size === 0) {
            listeners = undefined
            HybridNitroSQLite.setChangeHandler(connectionId)
          }
        },
      }
    },
    clear() {
      listeners?.clear()
      listeners = undefined
    },
  }
}
