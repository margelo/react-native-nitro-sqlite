module.exports = {
  root: true,
  extends: '../../config/.eslintrc.js',
  // SwiftPM links native packages under ios/build, including this repository's packages.
  ignorePatterns: ['ios/build'],
  parserOptions: {
    project: ['./tsconfig.json', './expo/tsconfig.json'],
    tsconfigRootDir: __dirname,
  },
  overrides: [
    {
      files: [
        'babel.config.shared.js',
        'macos/**/*.{js,mjs}',
        'windows/**/*.{js,mjs}',
      ],
      parserOptions: {
        project: null,
      },
      rules: {
        '@typescript-eslint/no-require-imports': 'off',
      },
    },
  ],
}
