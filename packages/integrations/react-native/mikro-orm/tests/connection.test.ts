import * as nodeModule from 'node:module'
import { registerBehaviorTests } from '../../../../../shared/orm/mikro-orm/tests/behavior.ts'
import { resolve } from './resolve.mjs'

if (nodeModule.registerHooks) {
  nodeModule.registerHooks({ resolve })
} else {
  nodeModule.register('./resolve.mjs', import.meta.url)
}

const { open, resetAllDatabases } = await import(
  '../../../../react-native-nitro-sqlite/src/mock.ts'
)
const { nativeHooks } = await import('./nativeMock.ts')
const { NitroSQLiteDriver } = await import('../src/index.ts')

registerBehaviorTests({
  open,
  resetAllDatabases,
  nativeHooks,
  NitroSQLiteDriver,
})
