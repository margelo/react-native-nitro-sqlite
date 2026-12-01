const runtimeEnvironment = Reflect.get(globalThis.process ?? {}, 'env')

// Keep MikroORM's Node-style environment access local to its browser bundle.
export const mikroOrmEnvironment =
  typeof runtimeEnvironment === 'string'
    ? { NODE_ENV: runtimeEnvironment }
    : (runtimeEnvironment ?? {})
