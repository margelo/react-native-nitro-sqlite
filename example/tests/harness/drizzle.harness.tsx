import '@/initGlobals'
import React from 'react'
import { describe, expect, it, render, waitUntil } from 'react-native-harness'
import { open } from 'react-native-nitro-sqlite'
import { sql } from 'drizzle-orm'
import { users } from 'react-native-nitro-sqlite-drizzle/src/__tests__/fixtures/schema'
import { drizzle, useMigrations } from 'react-native-nitro-sqlite-drizzle'
import migrations from 'react-native-nitro-sqlite-drizzle/src/__tests__/fixtures/drizzle/migrations'
import { registerDrizzleUnitTests } from '@tests/unit'
import init from './init'

init()
registerDrizzleUnitTests()

describe('useMigrations', () => {
  it('reports success once the migrations ran', async () => {
    const connection = open({ name: 'test_drizzle_hook' })
    const db = drizzle(connection)
    let state: ReturnType<typeof useMigrations> | undefined
    function Migrations() {
      state = useMigrations(db, migrations)
      return null
    }

    await render(<Migrations />)
    await waitUntil(() => state?.success)

    expect(
      connection.execute("SELECT name FROM sqlite_master WHERE name = 'users'")
        .results,
    ).toEqual([{ name: 'users' }])
    connection.close()
    connection.delete()
  })
})

describe('transaction integrity', () => {
  for (const action of ['ROLLBACK', 'ABORT']) {
    it(`checks native transaction state after a caught ${action} constraint`, async () => {
      const connection = open({ name: `integrity_${action}` })
      try {
        connection.execute(
          'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL)',
        )
        const db = drizzle(connection)
        let ranChild = false
        const [outcome] = await Promise.allSettled([
          db.transaction(async (tx) => {
            await tx.insert(users).values({ id: 1, name: 'Outer' })
            const [constraint] = await Promise.allSettled([
              tx.run(
                sql.raw(
                  `INSERT OR ${action} INTO users VALUES (1, 'Duplicate')`,
                ),
              ),
            ])
            expect(constraint?.status).toBe('rejected')
            const [child] = await Promise.allSettled([
              tx.transaction(async (nested) => {
                ranChild = true
                await nested.transaction(async (deep) => {
                  await deep.insert(users).values({ id: 2, name: 'Child' })
                })
              }),
            ])
            expect(child?.status).toBe(
              action === 'ABORT' ? 'fulfilled' : 'rejected',
            )
            const [write] = await Promise.allSettled([
              tx.insert(users).values({ id: 3, name: 'Parent' }),
            ])
            expect(write?.status).toBe(
              action === 'ABORT' ? 'fulfilled' : 'rejected',
            )
          }),
        ])
        expect(outcome?.status).toBe(
          action === 'ABORT' ? 'fulfilled' : 'rejected',
        )
        expect(ranChild).toBe(action === 'ABORT')
        expect(await db.select().from(users).orderBy(users.id)).toEqual(
          action === 'ABORT'
            ? [
                { id: 1, name: 'Outer' },
                { id: 2, name: 'Child' },
                { id: 3, name: 'Parent' },
              ]
            : [],
        )
      } finally {
        connection.close()
        connection.delete()
      }
    })
  }

  for (const shouldRollback of [false, true]) {
    it(`expires a native child query scope while its parent remains active: rollback=${shouldRollback}`, async () => {
      const connection = open({ name: `child_scope_${shouldRollback}` })
      try {
        connection.execute(
          'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL)',
        )
        const db = drizzle(connection)
        await db.transaction(async (parent) => {
          const escaped: Array<() => Promise<unknown>> = []
          const [child] = await Promise.allSettled([
            parent.transaction(async (nested) => {
              const prepared = nested
                .insert(users)
                .values({ id: 2, name: 'Escaped' })
                .prepare()
              const select = nested.select().from(users).prepare()
              escaped.push(
                () => prepared.run(),
                () => select.all(),
                () => select.get(),
                () => select.values(),
                () =>
                  nested.run(sql`INSERT INTO users VALUES (3, 'Escaped raw')`),
                () =>
                  nested.insert(users).values({ id: 4, name: 'Late' }).run(),
              )
              await nested.insert(users).values({ id: 1, name: 'Child' })
              if (shouldRollback) nested.rollback()
            }),
          ])
          expect(child?.status).toBe(shouldRollback ? 'rejected' : 'fulfilled')
          for (const query of escaped) {
            const [outcome] = await Promise.allSettled([query()])
            expect(outcome?.status).toBe('rejected')
          }
          await parent.transaction(async (nested) => {
            await nested.transaction(async (deep) => {
              await deep.insert(users).values({ id: 5, name: 'Valid' })
            })
          })
        })
        expect(await db.select().from(users).orderBy(users.id)).toEqual([
          ...(shouldRollback ? [] : [{ id: 1, name: 'Child' }]),
          { id: 5, name: 'Valid' },
        ])
      } finally {
        connection.close()
        connection.delete()
      }
    })
  }

  for (const method of ['executeAsync', 'executeRawAsync'] as const) {
    it(`checks native queued ${method} writes and permits the next transaction`, async () => {
      const connection = open({ name: `queued_integrity_${method}` })
      try {
        connection.execute('CREATE TABLE items (id INTEGER PRIMARY KEY)')
        const failed = connection.transaction(async (tx) => {
          tx.execute('INSERT INTO items VALUES (1)')
          const outcomes = await Promise.allSettled([
            tx[method]('INSERT OR ROLLBACK INTO items VALUES (1)'),
            tx[method]('SAVEPOINT child'),
            tx[method]('INSERT INTO items VALUES (2)'),
          ])
          expect(outcomes.map((outcome) => outcome.status)).toEqual([
            'rejected',
            'rejected',
            'rejected',
          ])
          for (const query of [
            'SAVEPOINT retry',
            'INSERT INTO items VALUES (2)',
          ]) {
            for (const syncMethod of ['execute', 'executeRaw'] as const) {
              const [outcome] = await Promise.allSettled([
                Promise.resolve().then(() => tx[syncMethod](query)),
              ])
              expect(outcome?.status).toBe('rejected')
            }
          }
        })
        const failedOutcome = Promise.allSettled([failed])
        const next = connection.transaction(async (tx) => {
          await tx[method]('INSERT INTO items VALUES (3)')
          tx.commit()
        })
        const queuedWrite = connection.executeAsync(
          'INSERT INTO items VALUES (4)',
        )
        expect((await failedOutcome)[0]?.status).toBe('rejected')
        await Promise.all([next, queuedWrite])
        expect(
          connection.execute('SELECT * FROM items ORDER BY id').results,
        ).toEqual([{ id: 3 }, { id: 4 }])
      } finally {
        connection.close()
        connection.delete()
      }
    })
  }
})
