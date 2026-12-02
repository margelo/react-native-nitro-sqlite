# Documentation requirements

- Document every public-facing API when adding or changing it. Add TypeDoc-compatible JSDoc to exported TypeScript functions, types, interfaces, and Nitro specs. Document native declarations that users encounter directly or through generated references.
- Explain behavior, parameters, return values, lifecycle, and relevant errors in the source comments. Treat indirectly exposed types and methods as public when users can reach them.
- Update the guides for the release that ships a feature or behavior change. Explain the underlying SQLite concept before showing Nitro SQLite usage.
- The API reference is generated from source comments. Run the docs build to check the generated pages; do not edit generated API pages by hand.

## Documentation versions

- Serve the current stable npm release at the unversioned `/docs`, `/api`, and Markdown URLs. A prerelease gets an explicit version in its URLs and the header selector. Promote it only when its stable release is published on npm.
- In repository READMEs and Markdown, link to the published guide or API page on https://sqlite.margelo.com with an absolute URL. Use an explicit edition for prerelease or archive-specific instructions. Within Fumadocs, use the rendered `/docs/` or `/api/` route. Never use a Markdown source file as the link destination.
- Keep one edition per major and minor, with patches grouped under `MAJOR.MINOR.x`. Preserve the previous edition's guides and generated API from its release tag when promoting a new default. Keep published prerelease URLs working after promotion. Archive the prerelease under its existing URLs or redirect its guide, API, and Markdown paths to the promoted edition. Update the version registry, navigation, search, archives, and links in the new release’s READMEs and announcement together.
- During the 11.0 alpha, edit the prerelease guides in `docs/content/docs` and the stable guides in `docs/content/versions/10.5.x/docs`. The library sources on `main` generate the alpha API. Regenerate archived API references from the corresponding release.
- Keep `https://sqlite.margelo.com/docs/nitro-ui` as a public page. Until NitroUI reaches stable, the stable start and NitroUI pages must identify the first supporting release and link to its versioned installation and first-query guides.
- Show a maintenance banner only for documentation explicitly marked unsupported. Keep its link to the current stable docs. Before merging, build the site and verify the stable entry, NitroUI permalink, version selector, and archive URLs.
