import { extname } from 'node:path'

const packagesUrl = new URL('../../../../', import.meta.url).href

// Resolve Metro-style imports to the workspace sources and replace the native entry point.
export function resolve(specifier, context, nextResolve) {
  if (specifier === 'react-native-nitro-sqlite') {
    return nextResolve(
      new URL('./nativeMock.ts', import.meta.url).href,
      context,
    )
  }
  if (
    context.parentURL?.startsWith(packagesUrl) &&
    !context.parentURL.includes('/node_modules/') &&
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    extname(specifier) === ''
  ) {
    return nextResolve(`${specifier}.ts`, context)
  }
  return nextResolve(specifier, context)
}
