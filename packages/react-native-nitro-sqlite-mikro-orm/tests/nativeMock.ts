import { open as openMock } from '../../react-native-nitro-sqlite/src/mock.ts'

export const nativeHooks: {
  beforeExecute?: (sql: string) => Promise<void> | undefined
  beforeClose?: () => void
} = {}

export function open(options: Parameters<typeof openMock>[0]) {
  const database = openMock(options)
  const executeAsync: typeof database.executeAsync = async (sql, params) => {
    await nativeHooks.beforeExecute?.(sql)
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
