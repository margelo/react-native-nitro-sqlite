export const site = {
  name: 'NitroSQLite',
  description: 'SQLite for React Native on iOS, Android, macOS, and visionOS, with sync and async queries, transactions, and ORM integrations. NitroUI support is available in the 11.0 alpha. Built with Nitro Modules and maintained by Margelo.',
  url: 'https://sqlite.margelo.com',
  repositoryUrl: process.env.NEXT_PUBLIC_DOCS_REPOSITORY_URL ?? 'https://github.com/margelo/nitro-sqlite',
  gitRevision: process.env.NEXT_PUBLIC_DOCS_GIT_REVISION ?? 'main',
} as const

export function absoluteUrl(path: string): string {
  return new URL(path, site.url).toString()
}

export function sourceUrl(path: string): string {
  return `${site.repositoryUrl}/blob/${site.gitRevision}/${path}`
}
