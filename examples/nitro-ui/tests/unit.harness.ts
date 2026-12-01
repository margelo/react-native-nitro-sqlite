import '../src/polyfills'
import 'reflect-metadata'
import * as harness from 'nitro-ui-harness'
import { createMochaTestApi } from '../generated/tests/MochaAdapter'
import { setTestApi } from '../generated/tests/TestApi'
import {
  registerDrizzleUnitTests,
  registerSqliteVecUnitTests,
  registerTypeORMUnitTests,
  registerKyselyUnitTests,
  registerMikroORMUnitTests,
  registerUnitTestsForEnvironment,
} from '../generated/tests/unit/register'
import { bundledSQLPath, platform } from '../src/platform'

// Keep the existing suite assertions while reporting every test through the native harness.
setTestApi({
  ...harness,
  // Match the shared screen runner's 10-second timeout for every original case.
  it: (name, run, timeoutMs) => harness.it(name, run, timeoutMs ?? 10_000),
  expect: createMochaTestApi().api.expect,
})

harness.describe('Shared SQLite unit suites', () => {
  registerUnitTestsForEnvironment({
    platform: platform.OS,
    loadFileFixturePath: bundledSQLPath(),
  })
  registerTypeORMUnitTests()
  registerKyselyUnitTests()
  registerMikroORMUnitTests()
  registerDrizzleUnitTests()
  registerSqliteVecUnitTests()
})
