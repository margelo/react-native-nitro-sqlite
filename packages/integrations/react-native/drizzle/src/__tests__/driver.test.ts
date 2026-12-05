import { eq, sql } from 'drizzle-orm'
import { blob, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { open, resetAllDatabases } from 'react-native-nitro-sqlite/mock'
import type { NitroSQLiteConnection } from 'react-native-nitro-sqlite'
import { drizzle } from '../index'

const users = sqliteTable('users', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
})

const pets = sqliteTable('pets', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  ownerId: integer('owner_id'),
})

function createDatabase() {
  const connection = open({ name: 'drizzle' }) as NitroSQLiteConnection
  connection.execute(
    'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL)',
  )
  connection.execute(
    'CREATE TABLE pets (id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner_id INTEGER)',
  )
  return drizzle(connection)
}

afterEach(resetAllDatabases)

describe('drizzle', () => {
  it('binds blob views as ArrayBuffers containing only their bytes', async () => {
    const db = createDatabase()
    db.$client.execute('CREATE TABLE files (content BLOB, metadata BLOB)')
    const files = sqliteTable('files', {
      content: blob('content', { mode: 'buffer' }),
      metadata: blob('metadata', { mode: 'json' }),
    })
    const execute = jest.spyOn(db.$client, 'executeRawAsync')
    const bytes = Buffer.from([99, 1, 2, 88]).subarray(1, 3)
    const metadata = { name: 'receipt.jpg' }

    await db.insert(files).values({ content: bytes, metadata })

    const params = execute.mock.calls[0]?.[1]
    expect(params?.[0]).toBeInstanceOf(ArrayBuffer)
    expect(params?.[1]).toBeInstanceOf(ArrayBuffer)
    expect(params?.[0]).toEqual(Uint8Array.from([1, 2]).buffer)
    expect(await db.select().from(files)).toEqual([
      { content: Buffer.from([1, 2]), metadata },
    ])
    execute.mockRestore()
  })

  it('inserts and selects rows', async () => {
    const db = createDatabase()
    await db.insert(users).values([
      { id: 1, name: 'Dave' },
      { id: 2, name: 'Ritesh' },
    ])

    expect(await db.select().from(users)).toEqual([
      { id: 1, name: 'Dave' },
      { id: 2, name: 'Ritesh' },
    ])
    expect(await db.select().from(users).where(eq(users.id, 2)).get()).toEqual({
      id: 2,
      name: 'Ritesh',
    })
  })

  it('keeps both sides of a join whose columns share names', async () => {
    const db = createDatabase()
    await db.insert(users).values([
      { id: 1, name: 'Dave' },
      { id: 2, name: 'Ritesh' },
    ])
    await db.insert(pets).values({ id: 7, name: 'Rex', ownerId: 1 })

    expect(
      await db
        .select()
        .from(users)
        .leftJoin(pets, eq(pets.ownerId, users.id))
        .orderBy(users.id),
    ).toEqual([
      {
        users: { id: 1, name: 'Dave' },
        pets: { id: 7, name: 'Rex', ownerId: 1 },
      },
      { users: { id: 2, name: 'Ritesh' }, pets: null },
    ])
  })

  it('runs raw SQL and prepared queries', async () => {
    const db = createDatabase()
    await db.run(sql`INSERT INTO users (id, name) VALUES (1, 'Dave')`)

    expect(await db.all(sql`SELECT name FROM users`)).toEqual([
      { name: 'Dave' },
    ])
    expect(await db.get(sql`SELECT name FROM users`)).toEqual({ name: 'Dave' })
    expect(await db.values(sql`SELECT id, name FROM users`)).toEqual([
      [1, 'Dave'],
    ])

    const byId = db
      .select()
      .from(users)
      .where(eq(users.id, sql.placeholder('id')))
      .prepare()
    expect(await byId.get({ id: 1 })).toEqual({ id: 1, name: 'Dave' })
    expect(await byId.get({ id: 2 })).toBeUndefined()
  })

  it('commits transactions and rolls back savepoints and failures', async () => {
    const db = createDatabase()
    await db.transaction(async (tx) => {
      await tx.insert(users).values({ id: 1, name: 'Dave' })
      await tx
        .transaction(async (nested) => {
          await nested.insert(users).values({ id: 2, name: 'Ritesh' })
          nested.rollback()
        })
        .catch(() => undefined)
    })
    expect(await db.select().from(users)).toEqual([{ id: 1, name: 'Dave' }])

    await expect(
      db.transaction(async (tx) => {
        await tx.insert(users).values({ id: 3, name: 'Ada' })
        tx.rollback()
      }),
    ).rejects.toThrow('Rollback')
    expect(await db.select().from(users)).toEqual([{ id: 1, name: 'Dave' }])
  })

  it.each(['ROLLBACK', 'ABORT'])(
    'checks SQLite transaction state after a caught %s constraint',
    async (action) => {
      const db = createDatabase()
      const child = jest.fn(
        async (nested: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
          await nested.insert(users).values({ id: 2, name: 'Child' })
        },
      )
      const result = db.transaction(async (tx) => {
        await tx.insert(users).values({ id: 1, name: 'Outer' })
        await expect(
          tx.run(
            sql.raw(`INSERT OR ${action} INTO users VALUES (1, 'Duplicate')`),
          ),
        ).rejects.toThrow()
        if (action === 'ABORT') {
          await tx.transaction(child)
          await tx.insert(users).values({ id: 3, name: 'Parent' })
          return
        }
        await expect(tx.transaction(child)).rejects.toThrow()
        await expect(
          tx.insert(users).values({ id: 3, name: 'Escaped' }),
        ).rejects.toThrow()
      })
      if (action === 'ABORT') {
        await result
        expect(await db.select().from(users).orderBy(users.id)).toEqual([
          { id: 1, name: 'Outer' },
          { id: 2, name: 'Child' },
          { id: 3, name: 'Parent' },
        ])
      } else {
        await expect(result).rejects.toThrow()
        expect(child).not.toHaveBeenCalled()
        expect(await db.select().from(users)).toEqual([])
      }
    },
  )

  it.each([false, true])(
    'rejects queries and prepared queries from a finished child while its parent remains active: rollback=%s',
    async (shouldRollback) => {
      const db = createDatabase()
      await db.transaction(async (parent) => {
        let child:
          | Parameters<Parameters<typeof parent.transaction>[0]>[0]
          | undefined
        const escapedQueries: Array<() => Promise<unknown>> = []
        const result = parent.transaction(async (nested) => {
          child = nested
          const insert = nested
            .insert(users)
            .values({ id: 2, name: 'Escaped' })
            .prepare()
          const select = nested.select().from(users).prepare()
          escapedQueries.push(
            () => insert.run(),
            () => select.all(),
            () => select.get(),
            () => select.values(),
            () => nested.run(sql`INSERT INTO users VALUES (3, 'Raw escaped')`),
            () => nested.all(sql`SELECT * FROM users`),
            () => nested.get(sql`SELECT * FROM users`),
            () => nested.values(sql`SELECT * FROM users`),
          )
          await nested.insert(users).values({ id: 1, name: 'Child' })
          if (shouldRollback) nested.rollback()
        })
        if (shouldRollback) await expect(result).rejects.toThrow('Rollback')
        else await result
        for (const query of escapedQueries)
          await expect(query()).rejects.toThrow('finished transaction handle')
        await expect(
          child?.insert(users).values({ id: 4, name: 'Late' }),
        ).rejects.toThrow('finished transaction handle')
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
    },
  )

  it.each([true, false])(
    'rejects a sibling before SQL while the active sibling rolls back: %s',
    async (shouldRollback) => {
      const db = createDatabase()
      const started = Promise.withResolvers<void>()
      const resume = Promise.withResolvers<void>()
      const sibling = jest.fn(
        async (nested: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
          await nested.insert(users).values({ id: 2, name: 'Overlap' })
        },
      )

      await db.transaction(async (tx) => {
        const first = tx.transaction(async (nested) => {
          await nested.insert(users).values({ id: 1, name: 'First' })
          started.resolve()
          await resume.promise
          if (shouldRollback) nested.rollback()
          return 'first result'
        })
        await started.promise
        const second = await Promise.allSettled([tx.transaction(sibling)])
        resume.resolve()
        const firstResult = await Promise.allSettled([first])

        expect(second).toEqual([
          {
            status: 'rejected',
            reason: expect.objectContaining({
              message: expect.stringContaining(
                'Overlapping nested transactions',
              ),
            }),
          },
        ])
        expect(sibling).not.toHaveBeenCalled()
        expect(firstResult[0]?.status).toBe(
          shouldRollback ? 'rejected' : 'fulfilled',
        )
        await tx.transaction(async (nested) => {
          await nested.insert(users).values({ id: 3, name: 'Sequential' })
        })
      })

      expect(await db.select().from(users).orderBy(users.id)).toEqual([
        ...(shouldRollback ? [] : [{ id: 1, name: 'First' }]),
        { id: 3, name: 'Sequential' },
      ])
    },
  )

  it('allows deeper nesting, caught child rollback, and sequential reuse', async () => {
    const db = createDatabase()
    const result = await db.transaction(async (tx) => {
      await tx.insert(users).values({ id: 1, name: 'Outer' })
      return tx.transaction(async (child) => {
        await child.insert(users).values({ id: 2, name: 'Child' })
        await expect(
          child.transaction(async (grandchild) => {
            await grandchild.insert(users).values({ id: 3, name: 'Rollback' })
            await grandchild.transaction(async (greatGrandchild) => {
              await greatGrandchild
                .insert(users)
                .values({ id: 4, name: 'Also rollback' })
            })
            grandchild.rollback()
          }),
        ).rejects.toThrow('Rollback')
        return child.transaction(async (grandchild) => {
          await grandchild.insert(users).values({ id: 5, name: 'Keep' })
          return 42
        })
      })
    })

    expect(result).toBe(42)
    expect(await db.select().from(users).orderBy(users.id)).toEqual([
      { id: 1, name: 'Outer' },
      { id: 2, name: 'Child' },
      { id: 5, name: 'Keep' },
    ])
  })

  it('rejects ancestor nesting from a child instead of deadlocking', async () => {
    const db = createDatabase()
    await db.transaction(async (tx) => {
      await tx.transaction(async (child) => {
        await expect(tx.transaction(async () => undefined)).rejects.toThrow(
          'Overlapping nested transactions',
        )
        await child.transaction(async (grandchild) => {
          await grandchild.insert(users).values({ id: 1, name: 'Keep' })
        })
      })
    })
    expect(await db.select().from(users)).toEqual([{ id: 1, name: 'Keep' }])
  })

  it('releases a rolled-back savepoint and preserves the callback error', async () => {
    const original = createDatabase()
    const savepoints: string[] = []
    const db = drizzle(original.$client, {
      logger: {
        logQuery(query) {
          if (query.startsWith('savepoint '))
            savepoints.push(query.slice('savepoint '.length))
        },
      },
    })
    const failure = new Error('callback failed')
    await db.transaction(async (tx) => {
      await expect(
        tx.transaction(async (nested) => {
          await nested.insert(users).values({ id: 1, name: 'Rollback' })
          throw failure
        }),
      ).rejects.toBe(failure)
      expect(savepoints).toHaveLength(1)
      await expect(
        tx.run(sql.raw(`release savepoint ${savepoints[0]}`)),
      ).rejects.toThrow()
      await tx.transaction(async (nested) => {
        await nested.insert(users).values({ id: 2, name: 'Keep' })
      })
    })
    expect(await db.select().from(users)).toEqual([{ id: 2, name: 'Keep' }])
  })

  it('keeps top-level transactions serialized and independent connection scopes separate', async () => {
    const db = createDatabase()
    const otherConnection = open({ name: 'other' }) as NitroSQLiteConnection
    otherConnection.execute(
      'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL)',
    )
    const other = drizzle(otherConnection)
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const first = db.transaction(async (tx) =>
      tx.transaction(async (nested) => {
        await nested.insert(users).values({ id: 1, name: 'First' })
        started.resolve()
        await resume.promise
      }),
    )
    await started.promise
    const second = db.transaction(async (tx) =>
      tx.transaction(async (nested) => {
        await nested.insert(users).values({ id: 2, name: 'Second' })
      }),
    )
    try {
      await other.transaction(async (tx) =>
        tx.transaction(async (nested) => {
          await nested.insert(users).values({ id: 3, name: 'Independent' })
        }),
      )
    } finally {
      resume.resolve()
      await Promise.all([first, second])
    }
    expect(await db.select().from(users).orderBy(users.id)).toEqual([
      { id: 1, name: 'First' },
      { id: 2, name: 'Second' },
    ])
    expect(await other.select().from(users)).toEqual([
      { id: 3, name: 'Independent' },
    ])
  })

  it.each([false, true])(
    'finishes an unawaited child without waiting for it, nested parent: %s',
    async (isNestedParent) => {
      const db = createDatabase()
      const started = Promise.withResolvers<void>()
      // Never resolved before the parent settles, like a child that hangs.
      const resume = Promise.withResolvers<void>()
      let child: Promise<void> | undefined
      const runParent = async (
        parent: Parameters<Parameters<typeof db.transaction>[0]>[0],
      ) => {
        child = parent.transaction(async (nested) => {
          started.resolve()
          await resume.promise
          await nested.insert(users).values({ id: 1, name: 'Must not run' })
        })
        // Deliberately observe rejection without awaiting to exercise incorrect caller usage.
        child.catch(() => undefined)
        await started.promise
      }
      const outcome = await Promise.allSettled([
        db.transaction(async (tx) => {
          if (isNestedParent) {
            await expect(tx.transaction(runParent)).rejects.toThrow(
              'Await every nested transaction call',
            )
            await tx.insert(users).values({ id: 2, name: 'Outer survives' })
          } else {
            await runParent(tx)
          }
        }),
      ])
      if (isNestedParent) {
        expect(outcome[0]?.status).toBe('fulfilled')
      } else {
        expect(outcome).toEqual([
          {
            status: 'rejected',
            reason: expect.objectContaining({
              message: expect.stringContaining(
                'Await every nested transaction call',
              ),
            }),
          },
        ])
      }
      await db.transaction(async (tx) => {
        await tx.insert(users).values({ id: 3, name: 'Next transaction' })
      })
      resume.resolve()
      await expect(child).rejects.toThrow('finished transaction handle')
      expect(await db.select().from(users)).toEqual(
        isNestedParent
          ? [
              { id: 2, name: 'Outer survives' },
              { id: 3, name: 'Next transaction' },
            ]
          : [{ id: 3, name: 'Next transaction' }],
      )
    },
  )

  it('rejects a finished child query before binding or logging it', async () => {
    const original = createDatabase()
    const logQuery = jest.fn()
    const db = drizzle(original.$client, { logger: { logQuery } })
    const query = await db.transaction(async (tx) =>
      tx.transaction(async (nested) =>
        nested
          .select()
          .from(users)
          .where(eq(users.id, sql.placeholder('id')))
          .prepare(),
      ),
    )
    logQuery.mockReset().mockImplementation(() => {
      throw new Error('logger failure')
    })
    await expect(query.all()).rejects.toThrow('finished transaction handle')
    expect(logQuery).not.toHaveBeenCalled()
  })

  it('rejects nested calls through escaped handles after their callbacks finish', async () => {
    const db = createDatabase()
    await db.transaction(async (tx) => {
      const child = await tx.transaction(async (nested) => nested)
      await expect(child.transaction(async () => undefined)).rejects.toThrow(
        'finished transaction handle',
      )
      await tx.transaction(async (nested) => {
        await nested.insert(users).values({ id: 1, name: 'Keep' })
      })
    })
    const escaped = await db.transaction(async (tx) => tx)
    await expect(escaped.transaction(async () => undefined)).rejects.toThrow(
      'finished transaction handle',
    )
    expect(await db.select().from(users)).toEqual([{ id: 1, name: 'Keep' }])
  })

  it.each([
    { failedQuery: 'savepoint sp0', shouldThrow: false },
    { failedQuery: 'rollback to savepoint sp0', shouldThrow: true },
    { failedQuery: 'release savepoint sp0', shouldThrow: false },
    { failedQuery: 'release savepoint sp0', shouldThrow: true },
  ])(
    'forces outer rollback after a caught savepoint failure: $failedQuery, callback throws: $shouldThrow',
    async ({ failedQuery, shouldThrow }) => {
      const original = createDatabase()
      const failure = new Error(`Failed ${failedQuery}`)
      let shouldFail = true
      const db = drizzle(original.$client, {
        logger: {
          logQuery(query) {
            if (shouldFail && query === failedQuery) {
              shouldFail = false
              throw failure
            }
          },
        },
      })
      const callbackFailure = new Error('callback failure')
      await expect(
        db.transaction(async (tx) => {
          await tx.insert(users).values({ id: 1, name: 'Outer rollback' })
          const outcome = await Promise.allSettled([
            tx.transaction(async (nested) => {
              await nested
                .insert(users)
                .values({ id: 2, name: 'Nested rollback' })
              if (shouldThrow) throw callbackFailure
            }),
          ])
          const nestedResult = outcome[0]
          expect(nestedResult?.status).toBe('rejected')
          if (shouldThrow && nestedResult?.status === 'rejected') {
            expect(nestedResult.reason.cause).toBeInstanceOf(AggregateError)
            expect(nestedResult.reason.cause.errors).toEqual([
              callbackFailure,
              failure,
            ])
          }
          await expect(tx.transaction(async () => undefined)).rejects.toBe(
            failure,
          )
        }),
      ).rejects.toThrow(failure.message)
      expect(await db.select().from(users)).toEqual([])
      await db.transaction(async (tx) =>
        tx.transaction(async (nested) => {
          await nested.insert(users).values({ id: 3, name: 'Next transaction' })
        }),
      )
      expect(await db.select().from(users)).toEqual([
        { id: 3, name: 'Next transaction' },
      ])
    },
  )

  it('reserves the handle before a query logger can start a sibling', async () => {
    const original = createDatabase()
    const attempted = Promise.withResolvers<PromiseSettledResult<unknown>[]>()
    let reenter: () => void = () => undefined
    const db = drizzle(original.$client, {
      logger: {
        logQuery(query) {
          if (query === 'savepoint sp0') reenter()
        },
      },
    })
    await db.transaction(async (tx) => {
      reenter = () => {
        Promise.allSettled([
          tx.transaction(async (nested) => {
            await nested.insert(users).values({ id: 2, name: 'Overlap' })
          }),
        ]).then(attempted.resolve)
      }
      await tx.transaction(async (nested) => {
        await nested.insert(users).values({ id: 1, name: 'Keep' })
      })
      expect(await attempted.promise).toEqual([
        {
          status: 'rejected',
          reason: expect.objectContaining({
            message: expect.stringContaining('Overlapping nested transactions'),
          }),
        },
      ])
    })
    expect(await db.select().from(users)).toEqual([{ id: 1, name: 'Keep' }])
  })

  it('rolls back a throwing parent without waiting for its active child', async () => {
    const db = createDatabase()
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const parentFailure = new Error('parent failure')
    let child: Promise<void> | undefined
    const [result] = await Promise.allSettled([
      db.transaction(async (tx) => {
        child = tx.transaction(async (nested) => {
          started.resolve()
          await resume.promise
          await nested.insert(users).values({ id: 1, name: 'Must not run' })
        })
        child.catch(() => undefined)
        await started.promise
        throw parentFailure
      }),
    ])
    expect(result?.status).toBe('rejected')
    if (result?.status === 'rejected') {
      expect(result.reason.cause).toBeInstanceOf(AggregateError)
      expect(result.reason.cause.errors[0]).toBe(parentFailure)
      expect(result.reason.cause.errors[1].message).toContain(
        'Await every nested transaction call',
      )
    }
    resume.resolve()
    await expect(child).rejects.toThrow('finished transaction handle')
    expect(await db.select().from(users)).toEqual([])
  })
})
