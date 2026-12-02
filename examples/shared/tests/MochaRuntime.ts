import './MochaGlobals'
import 'mocha/mocha.js'

if (
  typeof Mocha === 'undefined' ||
  typeof Mocha.Suite !== 'function' ||
  typeof Mocha.Test !== 'function' ||
  typeof Mocha.Runner !== 'function'
) {
  throw new Error(
    'The Mocha browser runtime did not initialize its test constructors',
  )
}

export const MochaRuntime = Mocha
