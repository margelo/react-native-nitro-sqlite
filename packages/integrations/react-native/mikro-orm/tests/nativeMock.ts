import { open as openMock } from '../../../../react-native-nitro-sqlite/src/mock.ts'

export const nativeHooks: {
  beforeExecute?: (
    sql: string,
    database: ReturnType<typeof openMock>,
  ) => Promise<void> | undefined
  beforeClose?: () => void
} = {}

export function open(options: Parameters<typeof openMock>[0]) {
  const database = openMock(options)
  const executeAsync: typeof database.executeAsync = async (sql, params) => {
    await nativeHooks.beforeExecute?.(sql, database)
    return database.executeAsync(sql, params)
  }
  return {
    ...database,
    executeAsync,
    close: () => {
      nativeHooks.beforeClose?.()
      database.close()
    },
  }
}
