import { beforeEach, describe } from '../TestApi'
import { setupTestDb } from './common'
import registerLoadFileUnitTests from './specs/operations/loadFile.spec'
import registerExecuteUnitTests from './specs/operations/execute.spec'
import registerQueryResultUnitTests from './specs/operations/queryResults.spec'
import registerExecuteRawUnitTests from './specs/operations/executeRaw.spec'
import registerTransactionUnitTests from './specs/operations/transaction.spec'
import registerExecuteBatchUnitTests from './specs/operations/executeBatch.spec'
import registerPreparedStatementUnitTests from './specs/operations/preparedStatement.spec'
import registerChangeListenerUnitTests from './specs/operations/changeListener.spec'
import registerTypeORMUnitTestsSpecs from './specs/typeorm.spec'
import registerDatabaseQueueUnitTests from './specs/DatabaseQueue.spec'
import registerSqliteVecUnitTestsSpecs from './specs/sqlite-vec.spec'
import registerDrizzleUnitTestsSpecs from './specs/drizzle.spec'
import registerConnectionUnitTests from './specs/Connections.spec'
import registerBenchmarkDatabaseUnitTests from './specs/benchmarkDatabase.spec'

export function registerUnitTests() {
  beforeEach(setupTestDb)

  describe('operations/execute.spec.ts', registerExecuteUnitTests)
  describe('operations/queryResults.spec.ts', registerQueryResultUnitTests)
  describe('operations/executeRaw.spec.ts', registerExecuteRawUnitTests)
  describe('operations/transaction.spec.ts', registerTransactionUnitTests)
  describe('operations/executeBatch.spec.ts', registerExecuteBatchUnitTests)
  describe('operations/loadFile.spec.ts', registerLoadFileUnitTests)
  describe(
    'operations/preparedStatement.spec.ts',
    registerPreparedStatementUnitTests,
  )
  describe('operations/changeListener.spec.ts', registerChangeListenerUnitTests)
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
}
