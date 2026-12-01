jest.mock('react-native-nitro-modules', () => ({
  NitroModules: {
    createHybridObject: jest.fn((name: string) =>
      name === 'NitroSQLiteOnLoad' ? { init: jest.fn() } : { open: jest.fn() },
    ),
  },
}))

import { NitroModules } from 'react-native-nitro-modules'
import {
  NitroSQLite,
  NitroSQLiteError,
  NitroSQLiteExceptionType,
  open,
} from '../index'
import {
  NitroSQLiteError as ErrorFromErrors,
  NitroSQLiteExceptionType as ExceptionTypeFromErrors,
} from '../errors'
import { HybridNitroSQLite } from '../nitro'
import { executeRaw, executeRawAsync } from '../operations/execute'

describe('entrypoints', () => {
  it('shares the error class and category constants with the errors entry point', () => {
    expect(NitroSQLiteError).toBe(ErrorFromErrors)
    expect(NitroSQLiteExceptionType).toBe(ExceptionTypeFromErrors)
  })

  it('creates the native object and exposes its native and managed methods', () => {
    expect(NitroModules.createHybridObject).toHaveBeenCalledWith('NitroSQLite')
    expect(NitroSQLite.native).toBe(HybridNitroSQLite)
    expect(NitroSQLite.open).toBe(open)
    expect(NitroSQLite.open).not.toBe(HybridNitroSQLite.open)
    expect(NitroSQLite.executeRaw).toBe(executeRaw)
    expect(NitroSQLite.executeRawAsync).toBe(executeRawAsync)
  })

  it('uses the initialized database root on Android', () => {
    const create = jest.mocked(NitroModules.createHybridObject)
    create.mockClear()
    const root = { ...HybridNitroSQLite, databaseDirectory: '/files' }
    create.mockReturnValueOnce(root)
    jest.isolateModules(() => jest.requireActual('../nitro.android'))
    expect(create.mock.calls).toEqual([['NitroSQLite']])
  })

  it('initializes the database directory on older Android binaries', () => {
    const create = jest.mocked(NitroModules.createHybridObject)
    create.mockClear()
    jest.isolateModules(() => jest.requireActual('../nitro.android'))
    expect(create.mock.calls).toEqual([['NitroSQLite'], ['NitroSQLiteOnLoad']])
    expect(create.mock.results[1]?.value.init).toHaveBeenCalledTimes(1)
  })
})
