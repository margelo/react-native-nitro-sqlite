import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

export function materializeSources({
  packageDirectory,
  sharedDirectory,
  transformSource = (_file, content) => content,
}) {
  if (!existsSync(sharedDirectory)) {
    const requiredFiles = [
      'src/index.ts',
      'src/nitro.ts',
      'cpp/sqlite/sqlite3.c',
      'cpp/hybridObjects/HybridNitroSQLite.cpp',
      'THIRD_PARTY_NOTICES.md',
    ]
    if (
      requiredFiles.every((file) => existsSync(join(packageDirectory, file)))
    ) {
      return
    }
    throw new Error(
      'Missing shared SQLite sources. Use the workspace or a complete package archive.',
    )
  }

  // Read both inputs before touching generated files, including when the checkout is incomplete.
  const sources = new Map()
  for (const directory of ['src', 'cpp']) {
    collectFiles(
      join(sharedDirectory, directory),
      directory,
      sources,
      transformSource,
    )
    collectFiles(
      join(packageDirectory, 'platform', directory),
      directory,
      sources,
    )
  }
  sources.set(
    'THIRD_PARTY_NOTICES.md',
    readFileSync(join(sharedDirectory, 'THIRD_PARTY_NOTICES.md')),
  )

  for (const [file, content] of sources) {
    writeGeneratedFile(join(packageDirectory, file), content)
  }

  for (const directory of ['src', 'cpp']) {
    removeStaleFiles(join(packageDirectory, directory), directory, sources)
  }
}

// Bound generated permissions by both the caller's umask and an existing file's mode.
export function writeGeneratedFile(destination, content) {
  const generatedMode = 0o644 & ~process.umask()
  const previous = lstatSync(destination, { throwIfNoEntry: false })
  const previousMode = previous?.isFile() ? previous.mode & 0o7777 : undefined
  // Keep any permissions the user already removed when regenerating a file.
  const mode = generatedMode & (previousMode ?? generatedMode)
  if (previousMode !== undefined && readFileSync(destination).equals(content)) {
    if (previousMode !== mode) chmodSync(destination, mode)
    return
  }
  mkdirSync(dirname(destination), { recursive: true })
  const temporaryFile = `${destination}.${process.pid}.tmp`
  writeFileSync(temporaryFile, content, { mode })
  renameSync(temporaryFile, destination)
}

function collectFiles(
  directory,
  prefix,
  files,
  transform = (_file, content) => content,
) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(prefix, entry.name)
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      collectFiles(path, file, files, transform)
    } else {
      files.set(file, transform(file, readFileSync(path)))
    }
  }
}

function removeStaleFiles(directory, prefix, sources) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(prefix, entry.name)
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      removeStaleFiles(path, file, sources)
    } else if (!sources.has(file) && !entry.name.endsWith('.tmp')) {
      rmSync(path, { force: true })
    }
  }
}
