import { describe, expect, it } from 'nitro-ui-harness'
import { open } from 'nitro-sqlite'
import { createMigrationFixture } from '../generated/migrationTest'
import { isIOS } from '../src/platform'

const migration = createMigrationFixture(open)

describe('Database migration flow', () => {
  it('requires the marker from the previous build before opening files', () => {
    expect(() => migration.verifyMigrationFixture('   ')).toThrow()
  })

  if (isIOS) {
    it('seeds Documents or verifies the preceding Documents build in Application Support', () => {
      const database = open({ name: 'migration-screen-main.sqlite' })
      const path = database
        .execute<{ file: string }>('PRAGMA database_list')
        .rows.item(0)?.file
      database.close()
      if (path?.includes('/Documents/')) {
        const fixture = migration.seedMigrationFixture()
        console.info('Documents migration fixture', fixture)
        expect(
          fixture.mainPath.endsWith('/Documents/migration-screen-main.sqlite'),
        ).toBe(true)
        expect(
          fixture.attachedPath.endsWith(
            '/Documents/migration-screen-attached.sqlite',
          ),
        ).toBe(true)
        const reopened = open({ name: 'migration-screen-main.sqlite' })
        try {
          expect(
            reopened
              .execute<{
                marker: string
              }>('SELECT marker FROM migration_marker')
              .rows.item(0)?.marker,
          ).toBe(fixture.marker)
        } finally {
          reopened.close()
        }
        expect(() => migration.verifyMigrationFixture(fixture.marker)).toThrow()
      } else {
        // The second build reads the first build's stored marker without reseeding.
        const reopened = open({ name: 'migration-screen-main.sqlite' })
        let marker: string | undefined
        try {
          marker = reopened
            .execute<{ marker: string }>('SELECT marker FROM migration_marker')
            .rows.item(0)?.marker
        } finally {
          reopened.close()
        }
        expect(typeof marker).toBe('string')
        if (marker == null)
          throw new Error(
            'Run the Documents build before the Application Support build.',
          )
        const fixture = migration.verifyMigrationFixture(marker)
        console.info('Application Support migration fixture', fixture)
        expect(fixture.marker).toBe(marker)
        expect(
          fixture.mainPath.endsWith(
            '/Library/Application Support/migration-screen-main.sqlite',
          ),
        ).toBe(true)
        expect(
          fixture.attachedPath.endsWith(
            '/Library/Application Support/migration-screen-attached.sqlite',
          ),
        ).toBe(true)
        expect(() =>
          migration.verifyMigrationFixture(`${marker}-wrong`),
        ).toThrow()
      }
    })
  }
})
