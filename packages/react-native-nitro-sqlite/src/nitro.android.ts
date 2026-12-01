import { NitroModules, type HybridObject } from 'react-native-nitro-modules'
import type { NitroSQLite as NitroSQLiteSpec } from './specs/NitroSQLite.nitro'

export const HybridNitroSQLite =
  NitroModules.createHybridObject<NitroSQLiteSpec>('NitroSQLite')

// A JS-only update can still be running against the old Android binary.
if (!('databaseDirectory' in HybridNitroSQLite)) {
  NitroModules.createHybridObject<
    HybridObject<{ android: 'kotlin' }> & { init(): void }
  >('NitroSQLiteOnLoad').init()
}
