import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { materializeOrmSources } from './materialize-sources.mjs'

for (const [platform, host] of [
  ['nitro-ui', 'nitro-sqlite'],
  ['react-native', 'react-native-nitro-sqlite'],
]) {
  for (const orm of ['kysely', 'mikro-orm']) {
    test(`${host}-${orm} removes stale generated outputs and preserves authored files`, () => {
      const root = mkdtempSync(join(tmpdir(), 'sqlite-orm-materialize-'))
      try {
        const packageDirectory = join(root, 'packages/integrations', platform, orm)
        const canonical = join(root, 'shared/orm', orm)
        const sources = join(packageDirectory, 'src')
        mkdirSync(canonical, { recursive: true })
        mkdirSync(join(sources, '__tests__'), { recursive: true })
        mkdirSync(join(packageDirectory, 'scripts'))
        writeFileSync(
          join(packageDirectory, 'package.json'),
          JSON.stringify({ name: `${host}-${orm}` }),
        )
        writeFileSync(
          join(canonical, 'index.ts'),
          "export * from 'react-native-nitro-sqlite'\n",
        )
        writeFileSync(join(canonical, 'old.ts'), 'export const value = 1\n')
        writeFileSync(
          join(packageDirectory, 'README.md'),
          'authored package readme',
        )
        writeFileSync(join(sources, 'README.md'), 'authored source readme')
        writeFileSync(
          join(sources, '__tests__/authored.ts'),
          'authored nested test',
        )

        materializeOrmSources(packageDirectory)
        assert.equal(
          readFileSync(join(sources, 'index.ts'), 'utf8'),
          `export * from '${host}'\n`,
        )
        assert.ok(existsSync(join(sources, 'old.ts')))
        renameSync(join(canonical, 'old.ts'), join(canonical, 'renamed.ts'))
        materializeOrmSources(packageDirectory)
        assert.ok(!existsSync(join(sources, 'old.ts')))
        assert.ok(existsSync(join(sources, 'renamed.ts')))
        rmSync(join(canonical, 'renamed.ts'))
        materializeOrmSources(packageDirectory)
        assert.ok(!existsSync(join(sources, 'renamed.ts')))
        assert.equal(
          readFileSync(join(packageDirectory, 'README.md'), 'utf8'),
          'authored package readme',
        )
        assert.equal(
          readFileSync(join(sources, 'README.md'), 'utf8'),
          'authored source readme',
        )
        assert.equal(
          readFileSync(join(sources, '__tests__/authored.ts'), 'utf8'),
          'authored nested test',
        )

        copyFileSync(
          fileURLToPath(
            new URL(
              `../../packages/integrations/${platform}/${orm}/scripts/materialize.mjs`,
              import.meta.url,
            ),
          ),
          join(packageDirectory, 'scripts/materialize.mjs'),
        )
        // An archive has materialized sources but no shared workspace helper.
        rmSync(join(root, 'shared'), { recursive: true })
        const archiveRun = spawnSync(
          process.execPath,
          ['scripts/materialize.mjs'],
          {
            cwd: packageDirectory,
            encoding: 'utf8',
          },
        )
        assert.equal(archiveRun.status, 0, archiveRun.stderr)
        assert.equal(
          readFileSync(join(sources, 'index.ts'), 'utf8'),
          `export * from '${host}'\n`,
        )
        rmSync(join(sources, 'index.ts'))
        const incompleteArchive = spawnSync(
          process.execPath,
          ['scripts/materialize.mjs'],
          {
            cwd: packageDirectory,
            encoding: 'utf8',
          },
        )
        assert.notEqual(incompleteArchive.status, 0)
        assert.match(incompleteArchive.stderr, /ORM source is missing/)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    })
  }
}
