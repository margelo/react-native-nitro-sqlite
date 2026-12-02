import { Platform } from 'react-native'
import { describe, expect, it } from 'react-native-harness'
import { NitroSQLite } from '@nitro-sqlite/specs/NitroSQLite.nitro'
import { PlatformContext } from '@nitro-sqlite/specs/PlatformContext.nitro'

describe('Android database directories', () => {
  const androidTest = Platform.OS === 'android' ? it : it.skip

  androidTest(
    'opens a database under filesDir and supports file-backed temporary storage',
    () => {
      const { databaseDirectory, temporaryDirectory, legacyDatabaseDirectory } =
        PlatformContext
      expect(temporaryDirectory).toMatch(/\/cache$/)
      const root = new NitroSQLite(
        databaseDirectory,
        temporaryDirectory,
        legacyDatabaseDirectory,
      )
      const name = 'native-directories.sqlite'
      const location = 'native-directory-test'
      root.open(name, location)
      try {
        const { rows } = root.executeRaw(name, 'PRAGMA database_list')
        expect(rows[0]?.[2]).toMatch(
          /\/files\/native-directory-test\/native-directories\.sqlite$/,
        )
        root.execute(name, 'PRAGMA temp_store=FILE')
        root.execute(name, 'PRAGMA temp.cache_size=1')
        root.execute(name, 'CREATE TEMP TABLE spill (payload BLOB)')
        root.execute(name, 'INSERT INTO spill VALUES (zeroblob(1048576))')
        expect(
          root.executeRaw(name, 'SELECT length(payload) FROM spill').rows,
        ).toEqual([[1048576]])
      } finally {
        root.drop(name, location)
      }
    },
  )
})
