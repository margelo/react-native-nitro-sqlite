import { Platform, Settings } from 'react-native'
import { registerUnitTestsForEnvironment } from '../../../shared/tests/unit/register'

export {
  registerTypeORMUnitTests,
  registerKyselyUnitTests,
  registerMikroORMUnitTests,
  registerDrizzleUnitTests,
  registerSqliteVecUnitTests,
} from '../../../shared/tests/unit/register'

export function registerUnitTests() {
  const fixturePath: unknown =
    Platform.OS === 'ios' ? Settings.get('loadFileFixturePath') : undefined
  registerUnitTestsForEnvironment({
    platform: Platform.OS,
    loadFileFixturePath:
      typeof fixturePath === 'string' ? fixturePath : undefined,
  })
}
