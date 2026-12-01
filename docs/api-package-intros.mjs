const packageIntros = {
  'react-native-nitro-sqlite': `\`open({ name })\` returns a connection with query, transaction, and cleanup methods. This reference is generated from the React Native package. It documents the shared SQLite API, along with React Native's native interfaces and integration helpers. The NitroUI adapter has its own runtime bindings and setup requirements.

Start with [Supported platforms](/docs/supported-platforms), then follow the [React Native guide](/docs/react-native) or [NitroUI guide](/docs/nitro-ui). Use [Configuration](/docs/configuration) for React Native's \`package.json\` settings, [database lifecycle](/docs/guides/database-lifecycle) for opening and closing connections, and [parameters and results](/docs/guides/parameters-and-results) for queries and errors. For the Node-only test export, see [Test SQLite in Node](/docs/guides/node-test-mock).
`,
  'react-native-nitro-sqlite/mock': `Import \`react-native-nitro-sqlite/mock\` to run SQLite tests through \`better-sqlite3\` without loading the React Native module. See [Test SQLite in Node](/docs/guides/node-test-mock) for installation, Jest setup, shared connections, prepared statements, transactions, and cleanup.
`,
  'react-native-nitro-sqlite/plugin': `Add \`react-native-nitro-sqlite\` to your Expo app config's plugins to configure FTS5, additional SQLite compile definitions, iOS App Groups, and system SQLite during prebuild. Vector search has its own plugin in \`react-native-nitro-sqlite-vec\`.

Follow the [Expo configuration guide](/docs/configuration/expo) for app config examples and rebuild requirements. The types below describe the plugin options. Import them from \`react-native-nitro-sqlite/plugin\` to type an \`app.config.ts\`.
`,
  'react-native-nitro-sqlite-vec': `\`createVectorTable()\` creates a vector table, \`knnSearch()\` finds nearby matches, and \`isVecAvailable()\` checks extension availability on an open connection. This optional React Native package adds [sqlite-vec](https://github.com/asg017/sqlite-vec) to Nitro SQLite. It is not a NitroUI adapter.

Follow the [vector search guide](/docs/integrations/vector-search) for installation, platform setup, and a complete example. The functions and types below describe the helper API.
`,
}

for (const host of ['react-native-nitro-sqlite', 'nitro-sqlite']) {
  packageIntros[`${host}-kysely`] =
    `Create a Kysely SQLite dialect with \`createNitroSQLiteDialect()\`. Each Kysely instance opens an independent handle on first use and owns it until \`destroy()\`. Follow the [Kysely guide](/docs/integrations/orms/kysely) for installation, transactions, parameters, and migrations.\n`
  packageIntros[`${host}-mikro-orm`] =
    `Use \`NitroSQLiteDriver\` with explicit MikroORM entities and a database file name. Follow the [MikroORM guide](/docs/integrations/orms/mikro-orm) for installation, host bundler setup, transactions, and SQL dumps.\n`
  packageIntros[`${host}-typeorm`] =
    `Pass \`typeORMDriver\` to a TypeORM DataSource with \`type: 'react-native'\`. That string selects TypeORM's callback contract in either host. This companion replaces the deprecated driver import from the SQLite package root. Follow the [TypeORM guide](/docs/integrations/orms/typeorm) for installation and host setup.\n`
}

export function addPackageIntro(packageName, contents) {
  const intro = packageIntros[packageName]
  if (!intro) return contents

  const heading = `# ${packageName}\n\n`
  if (!contents.includes(heading)) {
    throw new Error(`Missing generated heading for ${packageName}`)
  }

  return contents.replace(heading, `${heading}${intro}\n`)
}
