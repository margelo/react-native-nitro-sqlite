import { open } from 'react-native-nitro-sqlite'
import { createMigrationFixture } from '../../shared/migrationTest'

export type { MigrationFixture } from '../../shared/migrationTest'

export const { seedMigrationFixture, verifyMigrationFixture } =
  createMigrationFixture(open)
