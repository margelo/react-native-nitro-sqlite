import { useLayoutEffect, useRef, useState } from 'react'
import { TapGestureRecognizer } from 'nitro-ui-renderer'

/**
 * Keeps a tap recognizer and its array stable for the mounted control.
 * Uses the latest committed callback and ignores taps while disabled or unmounted.
 * @param onPress Callback invoked for an enabled tap.
 * @param disabled Whether native tap recognition is disabled.
 * @returns The recognizer array accepted by a native view.
 */
export function useTapGesture(onPress: () => void, disabled = false) {
  const callback = useRef<(() => void) | undefined>(undefined)
  const [gestures] = useState(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => callback.current?.()
    return [tap]
  })
  useLayoutEffect(() => {
    callback.current = disabled ? undefined : onPress
    for (const gesture of gestures) gesture.isEnabled = !disabled
    return () => {
      callback.current = undefined
      for (const gesture of gestures) gesture.isEnabled = false
    }
  }, [disabled, gestures, onPress])
  return gestures
}
