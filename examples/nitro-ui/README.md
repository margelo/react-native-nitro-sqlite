# NitroUI SQLite Example

This app runs `nitro-sqlite` on iOS and Android. It uses the 11.0.0 adapter and companions from this checkout instead of npm with NitroUI SDK 0.2.0, React 19.3.0, and Nitro Core `1.0.0-alpha.nightly.137.gd4793c40b8b8`. The React Native example lives in `examples/react-native`.

## Run the app

From the repository root, enter the example and install its dependencies. Its lockfile pins the React and Nitro Core versions used by the standalone SDK. Installation prepares the local SQLite adapter and app modules. It generates both native projects with the initializers from the pinned NitroUI starter.

```sh
cd examples/nitro-ui
bun install --frozen-lockfile
bun run start
```

From a second terminal in `examples/nitro-ui`, run the command for your device.

```sh
bun run ios --device <simulator-udid>
bun run android --device <emulator-serial>
```

## Try the four screens

- **Unit Tests** runs the SQLite, Drizzle, Kysely, MikroORM, TypeORM, and sqlite-vec suites on the device. Expand a suite to inspect individual results.
- **Benchmarks** runs the selected workloads and lets you share the JSON results. Both example apps use the same cases.
- **SQL Console** opens a scratch database with `users` and `products` tables. Choose a sample or enter your own SQL. Leaving the screen deletes the scratch database.
- **Database migration** checks iOS storage across two builds. Start with `ios.databaseLocation` set to `Documents` in `native-settings.json`. Seed the databases and copy the marker. Change the setting to `ApplicationSupport`, run `bun run prepare:native`, and install the new build over the first one. Paste the marker and tap **Verify migration** to check both database paths and contents.

## Run the tests on a device

```sh
bun run test:harness:ios --device <simulator-udid> --test-timeout 10000
bun run test:harness:android --device <emulator-serial> --test-timeout 10000
```
