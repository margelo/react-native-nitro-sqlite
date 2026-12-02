import '../src/polyfills'
import { expect, it, render, waitFor } from 'nitro-ui-harness'
import { open } from 'nitro-sqlite'
import { drizzle, useMigrations } from 'nitro-sqlite-drizzle'
import { migrations } from '../generated/tests/unit/specs/drizzle.spec'

it('reports success after the schema is available', async () => {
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
      await waitFor(() => {
        if (state?.error) throw state.error
        expect(state?.success).toBe(true)
      })
      expect(
        connection.execute(
          "SELECT name FROM sqlite_master WHERE name = 'users'",
        ).results,
      ).toEqual([{ name: 'users' }])
    } finally {
      await screen.unmount()
    }
  } finally {
    connection.close()
    connection.delete()
  }
})
