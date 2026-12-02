# Nitro SQLite documentation

This directory contains the Next.js and Fumadocs site for Nitro SQLite. It is part of the repository's Bun workspace, and a full checkout uses the root lockfile for dependency installation. The API reference generator reads the package source and needs the full workspace dependencies.

## Local development

Use the package manager version pinned by the repository and Node.js 22.13 or newer. Install the workspace dependencies from the repository root. Then run its scripts from the repository root:

```sh
bun docs dev
bun docs build
```

| Script | Purpose |
| --- | --- |
| `dev` | Generate the MDX source and start the local development server. |
| `typecheck` | Generate the MDX source and route types, then check TypeScript. |
| `build` | Generate the MDX source and build the production site. |
| `start` | Serve a completed production build. |

## Documentation versions

The public site opens the stable release at `/docs` and `/api`. The header selector opens the same topic in another release when it exists. Each major and minor has an edition, and patches share one edition. The [stable installation guide](https://sqlite.margelo.com/docs/react-native) and [11.0.0 alpha NitroUI guide](https://sqlite.margelo.com/docs/11.0-alpha/nitro-ui) show both URL forms.

Edit working-release guides in `content/docs/` and tagged guides in `content/versions/<edition>/docs/`. Each MDX page has a title and description. Each directory's `meta.json` sets its sidebar order. Within a guide, links starting with `/docs` or `/api` follow the reader's edition. Include the version in the URL to link to a different edition.

When npm publishes a stable minor or major, copy its tagged guides, add the edition to `src/lib/versions.ts`, and keep the previous minor available. For a patch, update the existing edition. After promotion, preserve published prerelease links by archiving that edition or redirecting its guide, API, and Markdown URLs to the promoted release. The legacy 9.x entry has a maintenance banner.

## API reference

The build generates the working API from the package exports and source comments with TypeDoc. It also restores released API pages from the compressed snapshots in `api-archives/`. The 10.0 release published its API examples in its README. They appear in that edition's guide.

To refresh a released API, record its tag and commit in `api-archives/manifest.json`, then run `node docs/scripts/refresh-api-archives.mjs 10.5.x` from the repository root, substituting the release line you want to update. Commit the snapshot and manifest together. Development, type checking, and production builds restore the snapshots without fetching tags.

## Deployment

The intended Vercel project is [Margelo's react-native-nitro-sqlite project](https://vercel.com/margelo/react-native-nitro-sqlite). Configure its root directory as `docs/` and its framework preset as Next.js. Production deployments should follow `main`, with preview deployments for pull requests. Point `sqlite.margelo.com` at the production deployment. Check those project settings in Vercel before relying on them; this repository does not set the domain or branch policy.
