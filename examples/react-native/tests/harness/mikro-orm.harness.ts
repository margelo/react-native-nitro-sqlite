import '@/initGlobals'
import { Buffer as NativeBuffer } from '@craftzdog/react-native-buffer'
import { Buffer as ImportedBuffer } from 'buffer'
import { describe, expect, it } from 'react-native-harness'
import { registerMikroORMUnitTests } from '@tests/unit'
import init from './init'

init()
registerMikroORMUnitTests()

describe('MikroORM Buffer compatibility', () => {
  it('uses the native Buffer for imports and globals', () => {
    expect(globalThis.Buffer).toBe(NativeBuffer)
    expect(ImportedBuffer).toBe(NativeBuffer)
  })
})
