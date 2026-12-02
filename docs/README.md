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

Documentation pages are in `content/docs/`. Each `.mdx` page has `title` and `description` frontmatter. The `meta.json` files set section names and navigation order. Add or move a page in both its directory and the corresponding `meta.json`. The landing page and search route live in `src/app/`; shared site data lives in `src/lib/`.

The documentation describes one SQLite library with separate React Native and NitroUI adapters. Start with [Supported platforms](content/docs/supported-platforms.mdx), then use the [React Native guide](content/docs/react-native/index.mdx) or [NitroUI guide](content/docs/nitro-ui/index.mdx). The NitroUI guide uses the example's pinned SDK packages and a local adapter package that requires repository access. It does not assume an adapter release on npm.

## API reference

The site generates the `/api` reference from the public entry points listed in [typedoc.json](typedoc.json), with shared configuration in [typedoc.config.mjs](typedoc.config.mjs), including the ORM drivers and Kysely dialect. The generated MDX pages in `content/api/` are ignored by Git. Development, type checking, and production builds regenerate them and check public exports, key members, and internal links.

The [native access guide](content/docs/guides/sync-and-async.mdx) explains the raw Nitro interface and results. The [TypeORM guide](content/docs/integrations/orms/typeorm.mdx) describes the connection returned by `typeORMDriver.openDatabase`. Both guides link to generated reference pages for the relevant exported types.

## Deployment

The intended Vercel project is [Margelo's react-native-nitro-sqlite project](https://vercel.com/margelo/react-native-nitro-sqlite). Configure its root directory as `docs/` and its framework preset as Next.js. Production deployments should follow `main`, with preview deployments for pull requests. Point `sqlite.margelo.com` at the production deployment. Check those project settings in Vercel before relying on them; this repository does not set the domain or branch policy.
