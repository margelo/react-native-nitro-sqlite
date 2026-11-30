// https://github.com/react-native-community/cli/blob/main/docs/dependencies.md

module.exports = {
  dependency: {
    platforms: {
      /**
       * @type {import('@react-native-community/cli-types').IOSDependencyParams}
       */
      ios: {},
      macos: {},
      /**
       * @type {import('@react-native-community/cli-types').AndroidDependencyParams}
       */
      android: {},
      windows: {
        sourceDir: 'windows',
        projects: [
          {
            projectFile: 'RNNitroSQLite/RNNitroSQLite.vcxproj',
            directDependency: true,
          },
        ],
      },
    },
  },
}
