import * as nodeModule from 'node:module'
import { registerBehaviorTests } from '../../../../../shared/orm/kysely/tests/behavior.ts'
import { resolve } from './resolve.mjs'

if (nodeModule.registerHooks) {
  nodeModule.registerHooks({ resolve })
} else {
  nodeModule.register('./resolve.mjs', import.meta.url)
}

const { open, resetAllDatabases } = await import(
  '../../../../react-native-nitro-sqlite/src/mock.ts'
)
const { createNitroSQLiteDialect } = await import('../src/index.ts')

registerBehaviorTests({ open, resetAllDatabases, createNitroSQLiteDialect })
