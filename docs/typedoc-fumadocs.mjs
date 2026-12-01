import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { Application, Converter } from 'typedoc'
import {
  MarkdownPageEvent,
  MarkdownRendererEvent,
  MarkdownTheme,
  MemberRouter,
} from 'typedoc-plugin-markdown'
import { addPackageIntro } from './api-package-intros.mjs'
import {
  getRepositorySourceUrl,
  gitRevision,
  repositoryDirectory,
  repositoryUrl,
} from './site-repository.mjs'

export function load(app) {
  app.renderer.defineRouter('nitro-member', NitroMemberRouter)
  app.renderer.defineTheme('nitro-markdown', NitroMarkdownTheme)
  app.on(Application.EVENT_BOOTSTRAP_END, () => {
    app.options.setValue('theme', 'nitro-markdown')
    app.options.setValue('packageOptions', {
      ...app.options.getValue('packageOptions'),
      basePath: repositoryDirectory,
      sourceLinkTemplate: `${repositoryUrl}/blob/${gitRevision}/{path}#L{line}`,
    })
  })

  app.converter.on(
    Converter.EVENT_CREATE_DECLARATION,
    (context, reflection) => {
      if (!reflection.isReference() || reflection.comment) return

      // Follow barrel re-exports without inheriting the canonical declaration's docs.
      let symbol = context.getSymbolFromReflection(reflection)
      while (symbol?.flags & ts.SymbolFlags.Alias) {
        for (const declaration of symbol.declarations ?? []) {
          const comment = context.getNodeComment(declaration, false)
          if (comment) {
            reflection.comment = comment
            return
          }
        }
        symbol = context.checker.getImmediateAliasedSymbol(symbol)
      }
    },
    100, // Recover comments before TypeDoc processes their tags.
  )

  app.renderer.on(MarkdownPageEvent.BEGIN, (page) => {
    page.frontmatter = { ...page.frontmatter, title: page.model.name }

    if (page.model === page.project) {
      page.frontmatter.description =
        'Generated TypeScript reference for the shared SQLite API and optional ORM, query-builder, and Vec packages for React Native and NitroUI.'
    }
  })

  app.renderer.on(MarkdownPageEvent.END, (page) => {
    const contents =
      page.model === page.project
        ? page.contents.replace(
            /\*\*API Reference\*\*\n\n\*\*\*\n\n# API Reference\n\n/,
            'Nitro SQLite shares its managed TypeScript API across React Native and NitroUI. This reference is generated from the React Native package and includes its runtime bindings and integration helpers. Check [Supported platforms](/docs/supported-platforms), then follow the [React Native guide](/docs/react-native) or [NitroUI guide](/docs/nitro-ui) for host setup and differences.\n\nThe core package reference covers databases, queries, transactions, batches, results, and errors. The [ORM guides](/docs/integrations/orms) cover the TypeORM, MikroORM, Drizzle, and Kysely companion packages. TypeORM imports from the SQLite package root remain available for compatibility but are deprecated. The [Vec packages](/docs/integrations/vector-search) add vector tables and nearest-neighbor searches. The [Drizzle packages](/docs/integrations/orms/drizzle) run typed queries and migrations.\n\n',
          )
        : page.contents.replace(
            /\[\*\*API Reference\*\*\]\([^)]+\)\n\n\*\*\*\n\n/,
            '',
          )

    const withoutTypedocBreadcrumb = contents.replace(
      /^\[(?:\*\*)?API Reference(?:\*\*)?\]\([^\n]+\n\n/m,
      '',
    )
    const withIntro = addPackageIntro(page.model.name, withoutTypedocBreadcrumb)
    const withHybridSection = addHybridObjectsSection(withIntro)
    const withSourceHeader = addSourceHeader(page, withHybridSection)
    const withSignatures = styleSignatures(withSourceHeader)
    const withSourceLinks = addMissingSourceLinks(page, withSignatures)
    const withDefinitionSection = addDefinitionSection(withSourceLinks).replace(
      /https:\/\/github\.com\/[^/\s)]+\/[^/\s)]+\/blob\/[^/]+\/(packages\/[^\s)#]+)(?:#L(\d+))?/g,
      (_, path, line) => getRepositorySourceUrl(path, line),
    )

    page.contents = withDefinitionSection.replace(
      /\]\(([^)]+)\)/g,
      (link, href) => {
        if (
          href.startsWith('#') ||
          href.startsWith('/') ||
          /^[a-z][a-z\d+.-]*:/i.test(href)
        ) {
          return link
        }

        const url = new URL(href, `https://docs.example/api/${page.url}`)
        const pathname = url.pathname
          .replace(/\/index\.mdx$/, '')
          .replace(/\.mdx$/, '')
          .replace(/\/$/, '')

        return `](${pathname || '/api'}${url.search}${url.hash})`
      },
    )
  })

  app.renderer.on(MarkdownRendererEvent.END, (event) => {
    for (const packageName of event.project.children?.map(
      (child) => child.name,
    ) ?? []) {
      const hasHybridObjects = existsSync(
        join(event.outputDirectory, packageName, 'hybrid-objects'),
      )
      writeFileSync(
        join(event.outputDirectory, packageName, 'meta.json'),
        JSON.stringify(
          {
            title: packageName,
            pages: [
              'index',
              ...(hasHybridObjects ? ['hybrid-objects'] : []),
              '...',
            ],
          },
          null,
          2,
        ),
      )
      if (hasHybridObjects) {
        writeFileSync(
          join(
            event.outputDirectory,
            packageName,
            'hybrid-objects',
            'meta.json',
          ),
          JSON.stringify({ title: 'Hybrid Objects' }, null, 2),
        )
      }
    }
  })
}

class NitroMarkdownTheme extends MarkdownTheme {
  getRenderContext(page) {
    const context = super.getRenderContext(page)
    const referenceMember = context.partials.referenceMember
    context.partials.referenceMember = (model) => {
      const contents = referenceMember(model)
      return model.comment
        ? `${contents}\n\n${context.partials.comment(model.comment)}`
        : contents
    }
    return context
  }
}

class NitroMemberRouter extends MemberRouter {
  getReflectionDirectory(reflection) {
    const directory = super.getReflectionDirectory(reflection)
    return isHybridObject(reflection)
      ? directory.replace(/\/interfaces$/, '/hybrid-objects')
      : directory
  }
}

function isHybridObject(reflection) {
  // Nitro V1 exports the HybridObject base class through a NativeHybridObject constant.
  return reflection.extendedTypes?.some(
    (type) =>
      type.type === 'reference' &&
      ['HybridObject', 'NativeHybridObject'].includes(type.name),
  )
}

function addDefinitionSection(contents) {
  if (/^## /m.test(contents)) return contents

  return contents.replace(
    '<div className="api-signature">',
    '## Definition\n\n<div className="api-signature">',
  )
}

function addHybridObjectsSection(contents) {
  const match = contents.match(/^## Interfaces\n\n((?:- .+\n)+)/m)
  if (!match) return contents

  const entries = match[1].split('\n').filter(Boolean)
  const hybridEntries = entries.filter((entry) =>
    entry.includes('hybrid-objects/'),
  )
  if (hybridEntries.length === 0) return contents

  const interfaceEntries = entries.filter(
    (entry) => !entry.includes('hybrid-objects/'),
  )
  const withoutHybrids = contents.replace(
    match[0],
    interfaceEntries.length > 0
      ? `## Interfaces\n\n${interfaceEntries.join('\n')}\n`
      : '',
  )
  const firstGroup = withoutHybrids.search(
    /^## (?:Enumerations|Classes|Interfaces|Type Aliases|Variables|Functions)\s*$/m,
  )
  if (firstGroup < 0) return withoutHybrids

  return `${withoutHybrids.slice(0, firstGroup)}## Hybrid Objects\n\n${hybridEntries.join('\n')}\n\n${withoutHybrids.slice(firstGroup)}`
}

function addSourceHeader(page, contents) {
  const { model } = page
  const source = model.sources?.[0]
  if (!source) return contents

  const extension = source.fileName.match(
    /\.(ts|tsx|js|jsx|cpp|cc|c|hpp|h|kt|swift)$/,
  )?.[1]
  const languages = {
    ts: 'TypeScript',
    tsx: 'TypeScript',
    js: 'JavaScript',
    jsx: 'JavaScript',
    cpp: 'C++',
    cc: 'C++',
    c: 'C',
    hpp: 'C++',
    h: 'C++',
    kt: 'Kotlin',
    swift: 'Swift',
  }
  const language = languages[extension]
  if (!language) return contents

  const sourceUrl = getSourceUrl(page, source.fileName, source.line)
  const nativeLink = isHybridObject(model)
    ? getNativeImplementationLink({ url: sourceUrl })
    : undefined
  const languagesInHeader = nativeLink ? `${language},C++` : language
  const sourceLinks = [
    `[${language}](${sourceUrl})`,
    nativeLink ? `[C++](${nativeLink})` : undefined,
  ].filter(Boolean)
  const sourceLine = sourceLinks.length
    ? `**Source files:** ${sourceLinks.join(' · ')}\n\n`
    : ''

  return contents
    .replace(/^Defined in: [^\n]+\n\n/m, '')
    .replace(
      /^# (.+?)(\n\n)/m,
      `<ApiSymbolHeader title="${model.name}" languages="${languagesInHeader}" />$2${sourceLine}`,
    )
}

function styleSignatures(contents) {
  return contents.replace(
    /^> ([^\n]+)$/gm,
    '<div className="api-signature">\n\n$1\n\n</div>',
  )
}

function addMissingSourceLinks(page, contents) {
  return contents.replace(
    /^Defined in: ([^\n:]+):(\d+)$/gm,
    (original, fileName, line) => {
      // Declarations inherited from dependencies have no source file in this repository.
      if (fileName.replaceAll('\\_', '_').split('/').includes('node_modules'))
        return original
      return `Defined in: [${fileName}:${line}](${getSourceUrl(page, fileName, line)})`
    },
  )
}

function getSourceUrl(page, fileName, line) {
  if (fileName.startsWith('packages/'))
    return getRepositorySourceUrl(fileName, line)
  const packageName = page.url.split('/')[0]
  const sourcePath = fileName.startsWith('packages/')
    ? fileName
    : fileName.startsWith('react-native-nitro-sqlite')
      ? `packages/${fileName}`
      : `packages/${packageName}/${fileName.startsWith('src/') ? fileName : `src/${fileName}`}`

  return getRepositorySourceUrl(sourcePath, line)
}

function getNativeImplementationLink(source) {
  const prefix = `${repositoryUrl}/blob/${gitRevision}/`
  if (!source.url?.startsWith(prefix)) return undefined
  const match = source.url
    .slice(prefix.length)
    .match(
      /^(packages\/[^/]+(?:\/platform)?)\/src\/specs\/([^/]+)\.nitro\.ts#L\d+$/,
    )
  if (!match) return undefined

  const [, packagePath, specName] = match
  const nativePath = `${packagePath}/cpp/hybridObjects/Hybrid${specName}.hpp`
  return existsSync(new URL(`../${nativePath}`, import.meta.url))
    ? getRepositorySourceUrl(nativePath)
    : undefined
}
