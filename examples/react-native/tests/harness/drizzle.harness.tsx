import '@/initGlobals'
import React from 'react'
import { describe, expect, it, render, waitUntil } from 'react-native-harness'
import { open } from 'react-native-nitro-sqlite'
import { drizzle, useMigrations } from 'react-native-nitro-sqlite-drizzle'
import { registerDrizzleUnitTests } from '@tests/unit'
import { migrations } from '../../../shared/tests/unit/specs/drizzle.spec'
import init from './init'

init()
registerDrizzleUnitTests()

describe('useMigrations', () => {
  it('reports success once the migrations ran', async () => {
    const connection = open({ name: 'test_drizzle_hook' })
    try {
      const db = drizzle(connection)
      let state: ReturnType<typeof useMigrations> | undefined

      function Migrations() {
        state = useMigrations(db, migrations)
        return null
      }

      const screen = await render(<Migrations />)
      try {
        await waitUntil(() => state?.success || state?.error != null)
        expect(state?.error).toBe(undefined)
        expect(state?.success).toBe(true)
        expect(
          connection.execute(
            "SELECT name FROM sqlite_master WHERE name = 'users'",
          ).results,
        ).toEqual([{ name: 'users' }])
      } finally {
        screen.unmount()
      }
    } finally {
      connection.close()
      connection.delete()
    }
  })
})
