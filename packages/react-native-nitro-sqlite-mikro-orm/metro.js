const corePath = /[/\\]@mikro-orm[/\\]core[/\\]/

/**
 * Resolve MikroORM's file discovery and filesystem imports using its browser
 * conditions. Call this from the app's Metro resolver for each request.
 *
 * @param {import('metro-resolver').ResolutionContext} context Metro's resolver context.
 * @param {string} moduleName The requested module name.
 * @param {string | null} platform The target platform.
 * @returns {import('metro-resolver').Resolution} The resolved module.
 */
function resolveRequest(context, moduleName, platform) {
  if (
    moduleName === '@mikro-orm/core/file-discovery' ||
    moduleName === '@mikro-orm/core/fs-utils'
  ) {
    context = {
      ...context,
      unstable_conditionNames: [
        ...(context.unstable_conditionNames ?? []),
        'browser',
      ],
    }
  }

  return context.resolveRequest(context, moduleName, platform)
}

/**
 * Disable runtime-computed imports in MikroORM core and let Hermes handle its
 * Unicode property escapes. Static imports still go through Metro.
 *
 * @param {typeof import('@babel/core')} babel Babel's plugin API.
 * @returns {import('@babel/core').PluginObj} The Babel plugin.
 */
function babelPlugin({ types: t }) {
  function unsupportedImport() {
    return t.callExpression(
      t.memberExpression(t.identifier('Promise'), t.identifier('reject')),
      [
        t.newExpression(t.identifier('Error'), [
          t.stringLiteral('MikroORM cannot load modules dynamically on Metro'),
        ]),
      ],
    )
  }

  return {
    name: 'nitro-sqlite-mikro-orm-metro',
    visitor: {
      CallExpression(path, state) {
        if (!corePath.test(state.filename ?? '')) return
        if (!t.isImport(path.node.callee)) return
        if (t.isStringLiteral(path.node.arguments[0])) return

        path.replaceWith(unsupportedImport())
      },
      ImportExpression(path, state) {
        if (!corePath.test(state.filename ?? '')) return
        if (t.isStringLiteral(path.node.source)) return

        path.replaceWith(unsupportedImport())
      },
      RegExpLiteral(path, state) {
        if (!corePath.test(state.filename ?? '')) return
        if (!/\\[pP]\{/.test(path.node.pattern)) return

        // The React Native Babel preset's Unicode transform rejects these literals.
        path.replaceWith(
          t.newExpression(t.identifier('RegExp'), [
            t.stringLiteral(path.node.pattern),
            t.stringLiteral(path.node.flags),
          ]),
        )
      },
      MetaProperty(path, state) {
        if (!corePath.test(state.filename ?? '')) return
        if (path.node.meta.name !== 'import') return

        path.replaceWith(t.objectExpression([]))
      },
    },
  }
}

module.exports = { babelPlugin, resolveRequest }
