import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const { babelPlugin, resolveRequest } = require('../metro.js')
const { transformSync } = require('@babel/core')

test('adds browser conditions only to MikroORM filesystem entry points', () => {
  const requests: Array<{
    name: string
    conditions: string[]
    platform: string
  }> = []
  const context = {
    unstable_conditionNames: ['react-native'],
    resolveRequest(
      nextContext: { unstable_conditionNames: string[] },
      name: string,
      platform: string,
    ) {
      requests.push({
        name,
        conditions: nextContext.unstable_conditionNames,
        platform,
      })
      return { type: 'sourceFile', filePath: name }
    },
  }
  for (const name of [
    '@mikro-orm/core/file-discovery',
    '@mikro-orm/core/fs-utils',
    'app-module',
  ]) {
    assert.deepEqual(resolveRequest(context, name, 'ios'), {
      type: 'sourceFile',
      filePath: name,
    })
  }
  assert.deepEqual(
    requests.map((request) => request.conditions),
    [
      ['react-native', 'browser'],
      ['react-native', 'browser'],
      ['react-native'],
    ],
  )
  assert.deepEqual(context.unstable_conditionNames, ['react-native'])
})

test('rewrites computed imports and Unicode literals only inside MikroORM core', () => {
  const source =
    "const dynamic = import(name); const fixed = import('./fixed.js'); const letters = /\\p{L}+/u; const meta = import.meta;"
  const compile = (filename: string) =>
    transformSync(source, {
      babelrc: false,
      configFile: false,
      filename,
      plugins: [babelPlugin],
    }).code
  const transformed = compile('/app/node_modules/@mikro-orm/core/utils.js')
  assert.match(transformed, /Promise.reject/)
  assert.match(transformed, /import\(['"]\.\/fixed.js['"]\)/)
  assert.match(transformed, /new RegExp/)
  assert.doesNotMatch(transformed, /import.meta/)
  const application = compile('/app/src/index.js')
  assert.match(application, /import\(name\)/)
  assert.match(application, /import.meta/)
  assert.doesNotMatch(application, /Promise.reject/)
})
