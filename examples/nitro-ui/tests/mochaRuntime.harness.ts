import '../src/polyfills'
import { describe, expect, it } from 'nitro-ui-harness'
import { runTests, type MochaTestResult } from '../generated/tests/MochaSetup'
import {
  describe as registerSuite,
  it as registerTest,
} from '../generated/tests/TestApi'

describe('Unit Tests screen browser runner', () => {
  it('ignores unset cancellation handles and preserves native errors for invalid IDs', () => {
    expect(() =>
      Reflect.apply(globalThis.clearTimeout, globalThis, [undefined]),
    ).not.toThrow()
    expect(() =>
      Reflect.apply(globalThis.clearInterval, globalThis, [null]),
    ).not.toThrow()
    expect(() =>
      Reflect.apply(globalThis.clearTimeout, globalThis, ['invalid']),
    ).toThrow()
  })

  it('reports passed and failed Mocha cases in the standalone runtime', async () => {
    const results: MochaTestResult[] = []
    await runTests(
      (result) => {
        results.push(result)
        if (result.type === 'test' && result.status === 'failed') {
          console.error(
            `Mocha case "${result.title}" failed:\n${result.errorMsg}`,
          )
        }
      },
      () => {
        registerSuite('screen runner probe', () => {
          registerTest('passes', () => {})
          registerTest('reports a failure', () => {
            throw new Error('expected probe failure')
          })
        })
      },
    )
    const tests = results.filter((result) => result.type === 'test')
    expect(tests).toHaveLength(2)
    if (tests[0]?.status === 'failed') {
      throw new Error(
        `Mocha case "${tests[0].title}" failed:\n${tests[0].errorMsg}`,
      )
    }
    expect(tests[0]?.status).toBe('passed')
    expect(tests[1]?.status).toBe('failed')
    if (tests[1]?.status === 'failed') {
      expect(tests[1].errorMsg).toBe('expected probe failure')
    }
  })
})
