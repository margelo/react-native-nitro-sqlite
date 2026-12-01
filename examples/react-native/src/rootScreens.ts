import { HomeScreen } from './screens/HomeScreen'
import { UnitTestScreen } from './screens/UnitTestScreen'
import { BenchmarkScreen } from './screens/BenchmarkScreen'
import { SqlConsoleScreen } from './screens/SqlConsoleScreen'
import { MigrationTestScreen } from './screens/MigrationTestScreen'

// Shared by the native and macOS navigators. The first entry is the initial route.
export const rootScreens = {
  'NitroSQLite Example': {
    screen: HomeScreen,
    options: { title: 'React Native Nitro SQLite Example' },
  },
  'Unit Tests': UnitTestScreen,
  'Benchmarks': BenchmarkScreen,
  'SQL Console': SqlConsoleScreen,
  'Database Migration': MigrationTestScreen,
}
