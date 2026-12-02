import { useSyncExternalStore } from 'react'

/** Observable state owned by an app workflow rather than a mounted screen. */
export function createScreenStore<State>(initial: State) {
  let snapshot = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update(reducer: (previous: State) => State) {
      const next = reducer(snapshot)
      if (Object.is(next, snapshot)) return
      snapshot = next
      for (const listener of listeners) listener()
    },
  }
}

/** Subscribes the visible screen while keeping the workflow alive across navigation. */
export function useScreenStore<State>(
  store: ReturnType<typeof createScreenStore<State>>,
): State {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

type Workflow = 'tests' | 'benchmarks'
const activeWorkflow = createScreenStore<Workflow | undefined>(undefined)

/** Observes the database workload that currently owns the example's native resources. */
export function useActiveWorkflow(): Workflow | undefined {
  return useScreenStore(activeWorkflow)
}

/** Acquires exclusive ownership across test and benchmark screens. */
export function beginWorkflow(workflow: Workflow): boolean {
  if (activeWorkflow.getSnapshot() !== undefined) return false
  activeWorkflow.update(() => workflow)
  return true
}

/** Releases ownership after all database and native sampler cleanup has completed. */
export function finishWorkflow(workflow: Workflow): void {
  if (activeWorkflow.getSnapshot() === workflow)
    activeWorkflow.update(() => undefined)
}
