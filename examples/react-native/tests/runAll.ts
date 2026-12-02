import type { MochaTestResult } from '../../shared/tests/MochaSetup'
import { runTests } from '../../shared/tests/MochaSetup'
import {
  registerDrizzleUnitTests,
  registerSqliteVecUnitTests,
  registerTypeORMUnitTests,
  registerKyselyUnitTests,
  registerMikroORMUnitTests,
  registerUnitTests,
} from './unit'

export async function runAllTests(): Promise<MochaTestResult[]> {
  const results: MochaTestResult[] = []

  await runTests(
    (result) => results.push(result),
    registerUnitTests,
    registerTypeORMUnitTests,
    registerKyselyUnitTests,
    registerMikroORMUnitTests,
    registerSqliteVecUnitTests,
    registerDrizzleUnitTests,
  )

  return results
}
