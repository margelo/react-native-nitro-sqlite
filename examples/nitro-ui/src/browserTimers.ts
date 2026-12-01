const nativeClearTimeout = globalThis.clearTimeout
const nativeClearInterval = globalThis.clearInterval

// Browser libraries cancel unset handles. The native bridge accepts only actual timer IDs.
globalThis.clearTimeout = (
  handle: Parameters<typeof nativeClearTimeout>[0] | null | undefined,
) => {
  if (handle != null) nativeClearTimeout(handle)
}

globalThis.clearInterval = (
  handle: Parameters<typeof nativeClearInterval>[0] | null | undefined,
) => {
  if (handle != null) nativeClearInterval(handle)
}
