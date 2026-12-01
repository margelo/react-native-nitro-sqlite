import type { UnitTestEnvironment } from '../../register'
import { expect } from '../../common'
import { describe, it } from '../../../TestApi'
import { testDb } from '../../../db'

export default function registerLoadFileUnitTests(
  environment: UnitTestEnvironment,
) {
  if (environment.platform !== 'ios') {
    return
  }

  const loadFileFixturePath = environment.loadFileFixturePath

  describe('loadFile', () => {
    it('preserves the SQL error context and rolls back the completed commands', () => {
      if (typeof loadFileFixturePath !== 'string') {
        throw new Error('SQL import fixture path is missing')
      }
      testDb.execute(
        'CREATE TABLE LoadFileRegression (value TEXT NOT NULL) STRICT;',
      )

      let errorMessage: string | undefined
      try {
        testDb.loadFile(loadFileFixturePath)
      } catch (error) {
        if (!(error instanceof Error)) {
          throw error
        }

        errorMessage = error.message
      }

      expect(errorMessage).toContain('Could not load file:')
      expect(errorMessage).toContain('load-file-with-error.sql')
      expect(errorMessage).toContain('line 2')
      expect(errorMessage).toContain('THIS IS NOT VALID SQL;')
      expect(errorMessage).toContain('syntax error')

      const rollbackResult = testDb.execute(
        'SELECT COUNT(*) AS count FROM LoadFileRegression;',
      )
      expect(rollbackResult.rows?._array).toEqual([{ count: 0 }])

      testDb.execute(
        "INSERT INTO LoadFileRegression (value) VALUES ('connection remains usable');",
      )
      const usableConnectionResult = testDb.execute(
        'SELECT COUNT(*) AS count FROM LoadFileRegression;',
      )
      expect(usableConnectionResult.rows?._array).toEqual([{ count: 1 }])
    })
  })
}
