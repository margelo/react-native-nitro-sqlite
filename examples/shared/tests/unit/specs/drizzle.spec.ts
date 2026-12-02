import { Buffer } from 'buffer'
import { afterEach, beforeEach, describe, it } from '../../TestApi'
import { expect } from '../common'
import { eq, sql } from 'drizzle-orm'
import { blob, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { open } from '@example-sqlite/core'
import type { Connection } from '@example-sqlite/core'
import { drizzle, migrate } from '@example-sqlite/drizzle'
import type { NitroSQLiteDatabase } from '@example-sqlite/drizzle'

const users = sqliteTable('users', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
})

const pets = sqliteTable('pets', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  ownerId: integer('owner_id').references(() => users.id),
})

export const migrations = {
  journal: {
    entries: [{ idx: 0, when: 1, tag: '0000_init', breakpoints: true }],
  },
  migrations: {
    m0000: [
      'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL)',
      'CREATE TABLE pets (id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner_id INTEGER REFERENCES users(id))',
    ].join(';--> statement-breakpoint\n'),
  },
}

const DB_NAME = 'test_drizzle'
let connection: Connection
let db: NitroSQLiteDatabase

export default function registerDrizzleUnitTests() {
  beforeEach(async () => {
    connection = open({ name: DB_NAME })
    db = drizzle(connection)
    await migrate(db, migrations)
  })

  afterEach(() => {
    connection.close()
    connection.delete()
  })

  it('applies drizzle-kit migrations once', async () => {
    await Promise.all([migrate(db, migrations), migrate(db, migrations)])

    expect(
      connection.execute('SELECT created_at FROM __drizzle_migrations').results,
    ).toEqual(
      migrations.journal.entries.map((entry) => ({ created_at: entry.when })),
    )
  })

  it('rolls back a failed migration and allows the same entry to be retried', async () => {
    const next = {
      journal: {
        entries: [{ idx: 1, when: 2, tag: '0001_receipts', breakpoints: true }],
      },
      migrations: { m0001: 'CREATE TABLE receipts (id INTEGER PRIMARY KEY)' },
    }
    const broken = {
      ...next,
      migrations: {
        m0001:
          next.migrations.m0001 +
          ';--> statement-breakpoint\nSELECT FROM invalid',
      },
    }

    const [outcome] = await Promise.allSettled([migrate(db, broken)])
    expect(outcome?.status).toBe('rejected')
    const lookup = "SELECT name FROM sqlite_master WHERE name = 'receipts'"
    expect(connection.execute(lookup).results).toEqual([])

    await migrate(db, next)
    expect(connection.execute(lookup).results).toEqual([{ name: 'receipts' }])
  })

  it('round trips blob views and JSON through native bindings', async () => {
    connection.execute('CREATE TABLE files (content BLOB, metadata BLOB)')
    const files = sqliteTable('files', {
      content: blob('content', { mode: 'buffer' }).$type<Uint8Array>(),
      metadata: blob('metadata', { mode: 'json' }),
    })
    const bytes = Buffer.from([99, 1, 2, 88]).subarray(1, 3)
    const metadata = { name: 'receipt.jpg' }

    await db.insert(files).values({ content: bytes, metadata })

    expect(await db.select().from(files)).toEqual([
      { content: Buffer.from([1, 2]), metadata },
    ])
  })

  it('keeps both sides of a join whose columns share names', async () => {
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
    await db.run(sql`INSERT INTO users (id, name) VALUES (1, 'Dave')`)

    expect(await db.all(sql`SELECT name FROM users`)).toEqual([
      { name: 'Dave' },
    ])
    expect(await db.values(sql`SELECT id, name FROM users`)).toEqual([
      [1, 'Dave'],
    ])

    const byId = db
      .select()
      .from(users)
      .where(eq(users.id, sql.placeholder('id')))
      .prepare()
    expect(await byId.get({ id: 1 })).toEqual({ id: 1, name: 'Dave' })
    expect(await byId.get({ id: 2 })).toBe(undefined)
  })

  it('commits transactions and rolls back savepoints', async () => {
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
  })

  it('rejects writes after SQLite rolls back the outer transaction', async () => {
    const [transaction] = await Promise.allSettled([
      db.transaction(async (tx) => {
        await tx.insert(users).values({ id: 1, name: 'Outer' })
        const [duplicate] = await Promise.allSettled([
          tx.run(sql`INSERT OR ROLLBACK INTO users VALUES (1, 'Duplicate')`),
        ])
        expect(duplicate?.status).toBe('rejected')

        const [lateWrite] = await Promise.allSettled([
          tx.insert(users).values({ id: 2, name: 'Late' }),
        ])
        expect(lateWrite?.status).toBe('rejected')
      }),
    ])

    expect(transaction?.status).toBe('rejected')
    expect(await db.select().from(users)).toEqual([])
  })

  it('rolls back when tx.rollback() is called', async () => {
    let error: unknown
    try {
      await db.transaction(async (tx) => {
        await tx.insert(users).values({ id: 1, name: 'Dave' })
        tx.rollback()
      })
    } catch (e) {
      error = e
    }

    expect(error instanceof Error ? error.message : error).toBe('Rollback')
    expect(await db.select().from(users)).toEqual([])
  })

  it('rolls back pending migrations and records them once after retry', async () => {
    const appliedEntries = migrations.journal.entries
    const nextIndex = Math.max(...appliedEntries.map((entry) => entry.idx)) + 1
    const nextTimestamp =
      Math.max(...appliedEntries.map((entry) => entry.when)) + 1
    const pendingEntries = [
      {
        idx: nextIndex,
        when: nextTimestamp,
        tag: 'create_probe',
        breakpoints: true,
      },
      {
        idx: nextIndex + 1,
        when: nextTimestamp + 1,
        tag: 'seed_probe',
        breakpoints: true,
      },
    ]
    const retryKey = `m${String(nextIndex + 1).padStart(4, '0')}`
    const retry = {
      journal: { entries: [...appliedEntries, ...pendingEntries] },
      migrations: {
        ...migrations.migrations,
        [`m${String(nextIndex).padStart(4, '0')}`]:
          "CREATE TABLE migration_probe (id INTEGER PRIMARY KEY);--> statement-breakpoint INSERT INTO users (id, name) VALUES (1, 'Migrated');",
        [retryKey]: 'INSERT INTO migration_probe (id) VALUES (2);',
      },
    }
    const failed = {
      ...retry,
      migrations: {
        ...retry.migrations,
        [retryKey]: "INSERT INTO users (id, name) VALUES (1, 'Duplicate');",
      },
    }
    const readHistory = () =>
      connection.execute(
        'SELECT created_at FROM __drizzle_migrations ORDER BY created_at',
      ).results

    const [outcome] = await Promise.allSettled([migrate(db, failed)])
    expect(outcome?.status).toBe('rejected')
    expect(
      connection.execute(
        "SELECT name FROM sqlite_master WHERE name = 'migration_probe'",
      ).results,
    ).toEqual([])
    expect(await db.select().from(users)).toEqual([])
    expect(readHistory()).toEqual(
      appliedEntries.map((entry) => ({ created_at: entry.when })),
    )

    await Promise.all([migrate(db, retry), migrate(db, retry)])

    expect(
      connection.execute('SELECT id FROM migration_probe').results,
    ).toEqual([{ id: 2 }])
    expect(await db.select().from(users)).toEqual([{ id: 1, name: 'Migrated' }])
    expect(readHistory()).toEqual(
      retry.journal.entries.map((entry) => ({ created_at: entry.when })),
    )
  })

  it('continues nested and parent writes after a caught ABORT constraint', async () => {
    await db.transaction(async (tx) => {
      await tx.insert(users).values({ id: 1, name: 'Outer' })
      const [constraint] = await Promise.allSettled([
        tx.run(sql`INSERT OR ABORT INTO users VALUES (1, 'Duplicate')`),
      ])
      expect(constraint?.status).toBe('rejected')

      await tx.transaction(async (nested) => {
        await nested.transaction(async (deep) => {
          await deep.insert(users).values({ id: 2, name: 'Child' })
        })
      })
      await tx.insert(users).values({ id: 3, name: 'Parent' })
    })

    expect(await db.select().from(users).orderBy(users.id)).toEqual([
      { id: 1, name: 'Outer' },
      { id: 2, name: 'Child' },
      { id: 3, name: 'Parent' },
    ])
  })
}

export function registerTransactionIntegrityTests() {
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
                    nested.run(
                      sql`INSERT INTO users VALUES (3, 'Escaped raw')`,
                    ),
                  () =>
                    nested.insert(users).values({ id: 4, name: 'Late' }).run(),
                )
                await nested.insert(users).values({ id: 1, name: 'Child' })
                if (shouldRollback) nested.rollback()
              }),
            ])
            expect(child?.status).toBe(
              shouldRollback ? 'rejected' : 'fulfilled',
            )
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
}
