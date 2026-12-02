export type Section = 'docs' | 'api'

export type DocsVersion = {
  id: string
  label: string
  channel?: string
  unsupported?: boolean
}

export const stableVersion: DocsVersion = {
  id: '10.5.x',
  label: '10.5.x',
  channel: 'latest',
}
export const workingVersion: DocsVersion = {
  id: '11.0-alpha',
  label: '11.0.0',
  channel: 'alpha',
}

export const versions: DocsVersion[] = [
  workingVersion,
  stableVersion,
  ...['10.4.x', '10.3.x', '10.2.x', '10.1.x', '10.0.x'].map((id) => ({
    id,
    label: id,
  })),
  { id: '9.x-and-earlier', label: '≤9.x.x', unsupported: true },
]

export function readVersionPath(slugs: string[] = []) {
  const explicit = versions.find((version) => version.id === slugs[0])
  return {
    version: explicit ?? stableVersion,
    slugs: explicit ? slugs.slice(1) : slugs,
  }
}

export function sectionUrl(section: Section, version: DocsVersion) {
  return version.id === stableVersion.id
    ? `/${section}`
    : `/${section}/${version.id}`
}

/** Markdown authors can link within a release with /docs and /api, or link across releases with an explicit version. */
export function versionedHref(href: string, version: DocsVersion) {
  const path = href.replace(/^https:\/\/sqlite\.margelo\.com\//, '/')
  const match = /^\/(docs|api)(?=\/|#|\?|$)/.exec(path)
  if (!match || version.id === stableVersion.id) return href

  const rest = path.slice(match[0].length)
  const first = rest.split(/[/?#]/)[1]
  if (versions.some((entry) => entry.id === first)) return href
  return sectionUrl(match[1] === 'docs' ? 'docs' : 'api', version) + rest
}
