import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Converter } from 'typedoc'

const repositoryDirectory = fileURLToPath(new URL('../..', import.meta.url))
const revision = process.env.VERCEL_GIT_COMMIT_SHA
assert.match(revision ?? '', /^[a-f0-9]{40}$/)

export function load(app) {
  app.converter.on(Converter.EVENT_RESOLVE_END, (context) => {
    for (const reflection of Object.values(context.project.reflections)) {
      if (!reflection.sources) continue
      // Older themes invent repository links for inherited dependency declarations.
      reflection.sources = reflection.sources.filter((source) => {
        const path = relative(
          repositoryDirectory,
          source.fullFileName,
        ).replaceAll('\\', '/')
        if (path.split('/').includes('node_modules')) return false
        assert.ok(
          !path.startsWith('../'),
          `Source outside release export: ${path}`,
        )
        source.url = `https://github.com/margelo/react-native-nitro-sqlite/blob/${revision}/${path}#L${source.line}`
        return true
      })
    }
  })
}
