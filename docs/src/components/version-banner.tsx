import Link from 'next/link'
import { stableVersion, type DocsVersion } from '@/lib/versions'

export function VersionBanner({ version }: { version: DocsVersion }) {
  if (!version.unsupported) return null
  return (
    <aside
      aria-label="Documentation maintenance status"
      className="mb-6 rounded-lg border border-amber-400/60 bg-amber-100 px-5 py-4 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
    >
      <p>
        The documentation for Nitro SQLite {version.label} is no longer actively
        maintained.
      </p>
      <Link
        href="/docs"
        className="mt-2 inline-block font-semibold underline underline-offset-2"
      >
        Read the current stable documentation ({stableVersion.id}).
      </Link>
    </aside>
  )
}
