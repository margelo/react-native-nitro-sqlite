// Mocha's browser bundle resolves global/self/window internally, even when globalThis exists.
if (!('global' in globalThis)) {
  Object.defineProperty(globalThis, 'global', {
    value: globalThis,
    writable: true,
    configurable: true,
  })
}
