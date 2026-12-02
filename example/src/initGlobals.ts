import { Buffer as ReactNativeBuffer } from '@craftzdog/react-native-buffer'

declare global {
  // eslint-disable-next-line no-var
  var Buffer: typeof ReactNativeBuffer
}

if (!globalThis.process) {
  // @ts-expect-error - if process is not defined, we need to set it to an empty object
  globalThis.process = {}
}

globalThis.Buffer = ReactNativeBuffer
globalThis.process.cwd = () => 'sxsx'
globalThis.process.env = { NODE_ENV: 'production' }
