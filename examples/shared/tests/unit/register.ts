import registerKyselyUnitTestsSpecs from './specs/kysely.spec'
import registerMikroORMUnitTestsSpecs from './specs/mikro-orm.spec'
import registerDrizzleUnitTestsSpecs, {
  registerTransactionIntegrityTests,
} from './specs/drizzle.spec'
import { beforeEach, describe } from '../TestApi'
import { setupTestDb } from './common'
import registerLoadFileUnitTests from './specs/operations/loadFile.spec'
import registerExecuteUnitTests from './specs/operations/execute.spec'
import registerChangeListenerUnitTests from './specs/operations/changeListener.spec'
import registerExecuteRawUnitTests from './specs/operations/executeRaw.spec'
import registerQueryResultUnitTests from './specs/operations/queryResults.spec'
import registerTransactionUnitTests from './specs/operations/transaction.spec'
import registerExecuteBatchUnitTests from './specs/operations/executeBatch.spec'
import registerPreparedStatementUnitTests from './specs/operations/preparedStatement.spec'
import registerReadCancellationUnitTests from './specs/operations/readCancellation.spec'
import registerTypeORMUnitTestsSpecs from './specs/typeorm.spec'
import registerDatabaseQueueUnitTests from './specs/DatabaseQueue.spec'
import registerSqliteVecUnitTestsSpecs from './specs/sqlite-vec.spec'
import registerConnectionUnitTests from './specs/Connections.spec'
import registerBenchmarkDatabaseUnitTests from './specs/benchmarkDatabase.spec'

export interface UnitTestEnvironment {
  platform: string
  loadFileFixturePath?: string
}

export function registerUnitTestsForEnvironment(
  environment: UnitTestEnvironment,
) {
  beforeEach(setupTestDb)

  describe('operations/execute.spec.ts', registerExecuteUnitTests)
  describe('operations/changeListener.spec.ts', registerChangeListenerUnitTests)
  describe('operations/executeRaw.spec.ts', registerExecuteRawUnitTests)
  describe('operations/queryResults.spec.ts', registerQueryResultUnitTests)
  describe('operations/transaction.spec.ts', registerTransactionUnitTests)
  describe('operations/executeBatch.spec.ts', registerExecuteBatchUnitTests)
  describe('operations/loadFile.spec.ts', () =>
    registerLoadFileUnitTests(environment))
  describe(
    'operations/preparedStatement.spec.ts',
    registerPreparedStatementUnitTests,
  )
  describe(
    'operations/readCancellation.spec.ts',
    registerReadCancellationUnitTests,
  )
  describe('DatabaseQueue.spec.ts', registerDatabaseQueueUnitTests)
  describe('Connections.spec.ts', registerConnectionUnitTests)
  describe('benchmarkDatabase.spec.ts', registerBenchmarkDatabaseUnitTests)
}

export function registerTypeORMUnitTests() {
  describe('typeorm.spec.ts', registerTypeORMUnitTestsSpecs)
}

export function registerSqliteVecUnitTests() {
  describe('sqlite-vec.spec.ts', registerSqliteVecUnitTestsSpecs)
}

export function registerDrizzleUnitTests() {
  describe('drizzle.spec.ts', registerDrizzleUnitTestsSpecs)
  registerTransactionIntegrityTests()
}

export function registerKyselyUnitTests() {
  describe('kysely.spec.ts', registerKyselyUnitTestsSpecs)
}

export function registerMikroORMUnitTests() {
  describe('mikro-orm.spec.ts', registerMikroORMUnitTestsSpecs)
}
