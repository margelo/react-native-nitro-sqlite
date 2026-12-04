# Changelog

## [11.0.0-alpha.2](https://github.com/margelo/nitro-sqlite/compare/v11.0.0-alpha.1...v11.0.0-alpha.2) (2026-12-04)


### 🐛 Bug Fixes

* **docs:** show focus in the version selector ([#646](https://github.com/margelo/nitro-sqlite/issues/646)) ([998b536](https://github.com/margelo/nitro-sqlite/commit/998b536d970cb0117d22cd270db90f79ccf7678e))
* **release:** publish prereleases to latest for packages without a stable release ([#648](https://github.com/margelo/nitro-sqlite/issues/648)) ([6dbaed7](https://github.com/margelo/nitro-sqlite/commit/6dbaed71b8fec6d2c7eee3da88b0762f805dc758))


### 📚 Documentation

* add a README to the react-native-nitro-sqlite package ([#638](https://github.com/margelo/nitro-sqlite/issues/638)) ([75aab5a](https://github.com/margelo/nitro-sqlite/commit/75aab5a72fbb993a96bbfec954e49ad791a1cfb1))
* add a themed version selector ([#645](https://github.com/margelo/nitro-sqlite/issues/645)) ([d00a5e3](https://github.com/margelo/nitro-sqlite/commit/d00a5e38fa680157d9e65fae7623ee0632d5496b))
* link repository Markdown to published guides ([#644](https://github.com/margelo/nitro-sqlite/issues/644)) ([bdfa508](https://github.com/margelo/nitro-sqlite/commit/bdfa50838471d80464d7de20c4b1ac62fb4fc488))
* serve stable guides by default and archive each minor release ([#643](https://github.com/margelo/nitro-sqlite/issues/643)) ([8899083](https://github.com/margelo/nitro-sqlite/commit/8899083cf1de820a37deff6c86ca5975721499f0))

## [11.0.0-alpha.1](https://github.com/margelo/nitro-sqlite/compare/v11.0.0-alpha.0...v11.0.0-alpha.1) (2026-12-02)


### 🐛 Bug Fixes

* add repository metadata to nitro-sqlite and check it before publishing ([#635](https://github.com/margelo/nitro-sqlite/issues/635)) ([605c5d9](https://github.com/margelo/nitro-sqlite/commit/605c5d9e93838e5a50909b7ab80b270d385e0dc9))
* keep prerelease channels separate in the release plan ([#636](https://github.com/margelo/nitro-sqlite/issues/636)) ([f8c809c](https://github.com/margelo/nitro-sqlite/commit/f8c809c615ba868ceae5de658ddce4bc0ea9287f))

## [11.0.0-alpha.0](https://github.com/margelo/nitro-sqlite/compare/v10.5.0...v11.0.0-alpha.0) (2026-12-02)


### ⚠ BREAKING CHANGES

* Requires React Native 0.88 and Nitro V1.

### ✨ Features

* add Nitro V1 support ([#605](https://github.com/margelo/nitro-sqlite/issues/605)) ([1fd4e28](https://github.com/margelo/nitro-sqlite/commit/1fd4e280b4ba7d6207339bd22750a65f634b817e))
* add the NitroUI SQLite adapter ([#611](https://github.com/margelo/nitro-sqlite/issues/611)) ([6696ceb](https://github.com/margelo/nitro-sqlite/commit/6696ceb2f5649031103764b7fca191bdab6de777))
* add the NitroUI SQLite example app ([#614](https://github.com/margelo/nitro-sqlite/issues/614)) ([b94d204](https://github.com/margelo/nitro-sqlite/commit/b94d20495386538cbdca8e709c70e2a26f7a59d7))
* add Vec, Drizzle, Kysely, MikroORM and TypeORM for NitroUI ([#613](https://github.com/margelo/nitro-sqlite/issues/613)) ([d4fd983](https://github.com/margelo/nitro-sqlite/commit/d4fd983a7c8d256f65defc9a7f7cc898ac7da5bb))


### 🐛 Bug Fixes

* require core 11 in the vec and Drizzle peer ranges ([#620](https://github.com/margelo/nitro-sqlite/issues/620)) ([3e36f58](https://github.com/margelo/nitro-sqlite/commit/3e36f58ab97fdbe2369c3cd290443900540ea497))


### 🔄 Code Refactoring

* organize React Native packages and examples by runtime ([#612](https://github.com/margelo/nitro-sqlite/issues/612)) ([e173e7f](https://github.com/margelo/nitro-sqlite/commit/e173e7fae4cdfd0798aaca06f31e0cd155fcdf01))
* share SQLite sources across hosts ([#610](https://github.com/margelo/nitro-sqlite/issues/610)) ([10612cb](https://github.com/margelo/nitro-sqlite/commit/10612cb98a92c817a4d4108eeb6d6b8efd4fd0e8))


### 🏗️ Project configuration and build flow

* point package metadata and links to margelo/nitro-sqlite ([#617](https://github.com/margelo/nitro-sqlite/issues/617)) ([9c448f0](https://github.com/margelo/nitro-sqlite/commit/9c448f09b7b5aa361683590a5d880f33a06b8b20))


### 📚 Documentation

* cover React Native and NitroUI installation and usage ([#615](https://github.com/margelo/nitro-sqlite/issues/615)) ([8357e7d](https://github.com/margelo/nitro-sqlite/commit/8357e7d7e0cdde9dcf066874cf1d2c84012ca027))
* install the 11.0.0 alpha from the alpha tag ([#621](https://github.com/margelo/nitro-sqlite/issues/621)) ([da6cd27](https://github.com/margelo/nitro-sqlite/commit/da6cd27cc0e526097e91b4aa16bfa39a468c4be4))

## [10.5.0](https://github.com/margelo/react-native-nitro-sqlite/compare/v10.4.0...v10.5.0) (2026-12-01)


### ✨ Features

* add a Nitro SQLite driver for MikroORM ([#543](https://github.com/margelo/react-native-nitro-sqlite/issues/543)) ([efbe52a](https://github.com/margelo/react-native-nitro-sqlite/commit/efbe52a8536b4cc485d5c6d3b0a13771ab91ff42))
* add a standalone Kysely dialect for Nitro SQLite ([#582](https://github.com/margelo/react-native-nitro-sqlite/issues/582)) ([6c685ac](https://github.com/margelo/react-native-nitro-sqlite/commit/6c685ac85bf192ee440d238225136c6875ab432b))
* isolate TypeORM behind an optional adapter package ([#585](https://github.com/margelo/react-native-nitro-sqlite/issues/585)) ([6f62518](https://github.com/margelo/react-native-nitro-sqlite/commit/6f62518cf4e6951cf586f19a1c087b62d3c3f571))
* run the MikroORM driver under Metro ([#545](https://github.com/margelo/react-native-nitro-sqlite/issues/545)) ([20f4c0d](https://github.com/margelo/react-native-nitro-sqlite/commit/20f4c0d952b5773d3a813f148b5c057f007881d0))


### 💨 Performance Improvements

* **android:** stop pausing large async reads between row batches ([#572](https://github.com/margelo/react-native-nitro-sqlite/issues/572)) ([db02d97](https://github.com/margelo/react-native-nitro-sqlite/commit/db02d97087306918862c9cc1f5ead22a428bd76e))
* construct SQLite query results with final row storage ([#595](https://github.com/margelo/react-native-nitro-sqlite/issues/595)) ([ddfd734](https://github.com/margelo/react-native-nitro-sqlite/commit/ddfd7343e293582cc5811fc35f8021a5f58f9a0e))
* let frames run between row batches of large async reads ([#530](https://github.com/margelo/react-native-nitro-sqlite/issues/530)) ([6151fe8](https://github.com/margelo/react-native-nitro-sqlite/commit/6151fe81ed2d9c2c7aaf53533a87a7d838426e7d))
* skip redundant managed queue checks and empty sync draining ([#593](https://github.com/margelo/react-native-nitro-sqlite/issues/593)) ([3884725](https://github.com/margelo/react-native-nitro-sqlite/commit/3884725655e5412c565e203f08f7d23fdd7fdf9b))


### 🐛 Bug Fixes

* **ci:** cancel active runs after a pull request closes ([#604](https://github.com/margelo/react-native-nitro-sqlite/issues/604)) ([853c0eb](https://github.com/margelo/react-native-nitro-sqlite/commit/853c0eb318b8b140a71cf730d017d98130e8d977))
* **ci:** run release checks for manifest-only changes ([#601](https://github.com/margelo/react-native-nitro-sqlite/issues/601)) ([e99c514](https://github.com/margelo/react-native-nitro-sqlite/commit/e99c514524fcf6c62ae737c15d8d647e17df6019))
* **example:** render the static navigation config with createStaticNavigation ([#558](https://github.com/margelo/react-native-nitro-sqlite/issues/558)) ([9710cd6](https://github.com/margelo/react-native-nitro-sqlite/commit/9710cd6702e4943168a391bf150e14d3793de996))
* keep __proto__ and other inherited column names as own row properties ([#571](https://github.com/margelo/react-native-nitro-sqlite/issues/571)) ([f085db0](https://github.com/margelo/react-native-nitro-sqlite/commit/f085db0e8acff36cfa8dc28916ea7a12b7cfd727))


### 🔄 Code Refactoring

* **android:** initialize SQLite directories in the native root ([#581](https://github.com/margelo/react-native-nitro-sqlite/issues/581)) ([28698c0](https://github.com/margelo/react-native-nitro-sqlite/commit/28698c0a50cbd5646daa01936eb46ae70c5b5374))


### 🏗️ Project configuration and build flow

* configure CodeRabbit reviews for Nitro SQLite ([#532](https://github.com/margelo/react-native-nitro-sqlite/issues/532)) ([3f75db0](https://github.com/margelo/react-native-nitro-sqlite/commit/3f75db0dc20ffe5fe15ab8a9802d3097ce2ded72))
* include the MikroORM driver in coordinated releases ([#546](https://github.com/margelo/react-native-nitro-sqlite/issues/546)) ([ac0f0d8](https://github.com/margelo/react-native-nitro-sqlite/commit/ac0f0d808b2a6f9dcd981b355e1b4458cc6f54cc))
* include the TypeORM adapter in coordinated releases ([#586](https://github.com/margelo/react-native-nitro-sqlite/issues/586)) ([ff1c55a](https://github.com/margelo/react-native-nitro-sqlite/commit/ff1c55a3fdb2be3dcfa5522a164a92c3c3495937))
* point GitHub sponsoring to chrispader ([#588](https://github.com/margelo/react-native-nitro-sqlite/issues/588)) ([fd7831c](https://github.com/margelo/react-native-nitro-sqlite/commit/fd7831c297fc40d99fddd667f00d977017346ca5))
* skip CodeRabbit reviews on release PRs ([#603](https://github.com/margelo/react-native-nitro-sqlite/issues/603)) ([2507072](https://github.com/margelo/react-native-nitro-sqlite/commit/25070723d8a5f67c11c7e58939654e7853c12df1))


### 📚 Documentation

* explain how ORMs work with SQLite ([#587](https://github.com/margelo/react-native-nitro-sqlite/issues/587)) ([1bf4365](https://github.com/margelo/react-native-nitro-sqlite/commit/1bf436514bbebd9122e70f07510cb321ebc13a52))
* point agents to the QuickSQLite migration and the merged skill ([#529](https://github.com/margelo/react-native-nitro-sqlite/issues/529)) ([edaa49f](https://github.com/margelo/react-native-nitro-sqlite/commit/edaa49ff0ef05f510e6e85ac7df8ecc3abcfe29f))
* share the quick start for ORMs and Kysely ([#583](https://github.com/margelo/react-native-nitro-sqlite/issues/583)) ([2f1af14](https://github.com/margelo/react-native-nitro-sqlite/commit/2f1af148d08045c2029a5d96cdece1452064b996))

## [10.4.0](https://github.com/margelo/react-native-nitro-sqlite/compare/v10.3.1...v10.4.0) (2026-11-17)


### 🛠️ Dependency Upgrades

* **deps:** bump Chai to 6.3.0 ([#433](https://github.com/margelo/react-native-nitro-sqlite/issues/433)) ([c6fafff](https://github.com/margelo/react-native-nitro-sqlite/commit/c6fafff92e39cc6118f923148cd3e97f515181d1))
* **deps:** bump React Native to 0.88.1 ([#518](https://github.com/margelo/react-native-nitro-sqlite/issues/518)) ([e8d8a5c](https://github.com/margelo/react-native-nitro-sqlite/commit/e8d8a5c55961e6e0380afb01c7acb21db256eb5c))
* **deps:** bump TypeORM to 1.1.2 ([#446](https://github.com/margelo/react-native-nitro-sqlite/issues/446)) ([2630e11](https://github.com/margelo/react-native-nitro-sqlite/commit/2630e110afbeec562a2d1399101e21a7e470616a))


### ✨ Features

* add change listeners for committed row changes ([#516](https://github.com/margelo/react-native-nitro-sqlite/issues/516)) ([6664abd](https://github.com/margelo/react-native-nitro-sqlite/commit/6664abddf26f2e478284125e3780c0a33e2ab3a8))
* add Expo config plugins ([#512](https://github.com/margelo/react-native-nitro-sqlite/issues/512)) ([ad2387e](https://github.com/margelo/react-native-nitro-sqlite/commit/ad2387ecaa6b5b1d981c604cf30442cbf5118266))
* **ios:** read SQLite settings from Podfile.properties.json ([#511](https://github.com/margelo/react-native-nitro-sqlite/issues/511)) ([3465f51](https://github.com/margelo/react-native-nitro-sqlite/commit/3465f51e0b5c3aec1bb1dbee7ac227f95cec213e))


### 🐛 Bug Fixes

* **android:** apply every nitroSqliteFlags definition ([#519](https://github.com/margelo/react-native-nitro-sqlite/issues/519)) ([a3a589a](https://github.com/margelo/react-native-nitro-sqlite/commit/a3a589ad0ddba6d625a1fed99e96fc14ac953ac5))
* **macos:** declare macOS 10.15 as the minimum deployment target ([#508](https://github.com/margelo/react-native-nitro-sqlite/issues/508)) ([5bf7745](https://github.com/margelo/react-native-nitro-sqlite/commit/5bf77454ec665b0d4dfe97f7d64d1811d83b57b9))
* wait for row batches that arrive after an async result ([#515](https://github.com/margelo/react-native-nitro-sqlite/issues/515)) ([18907e6](https://github.com/margelo/react-native-nitro-sqlite/commit/18907e63bc8add39541a2ef4e703437369ac94ee))


### 🏗️ Project configuration and build flow

* **deps-dev:** bump @react-native-harness/cli to 1.7.0 ([#506](https://github.com/margelo/react-native-nitro-sqlite/issues/506)) ([486a661](https://github.com/margelo/react-native-nitro-sqlite/commit/486a6617e1bf651882c60e40b0a8743db828d7a0))
* **deps-dev:** bump @react-native-harness/platform-android to 1.7.0 ([#507](https://github.com/margelo/react-native-nitro-sqlite/issues/507)) ([f61af25](https://github.com/margelo/react-native-nitro-sqlite/commit/f61af257376b89f9ab9c146b5c385bbe539efcc4))
* **deps-dev:** support better-sqlite3 13 ([#435](https://github.com/margelo/react-native-nitro-sqlite/issues/435)) ([5e2508b](https://github.com/margelo/react-native-nitro-sqlite/commit/5e2508b1da8f0868ba8b069203f8c4bfbdb352d3))
* **example:** add an Expo example that uses the config plugins ([#520](https://github.com/margelo/react-native-nitro-sqlite/issues/520)) ([85828b4](https://github.com/margelo/react-native-nitro-sqlite/commit/85828b48da420e5352544d930b81ca4ca28c9d77))
* **example:** keep Drizzle fixtures in Metro builds without watchman ([#509](https://github.com/margelo/react-native-nitro-sqlite/issues/509)) ([cfb2f42](https://github.com/margelo/react-native-nitro-sqlite/commit/cfb2f427d376335f81579d2aa995158f7b28661f))

## [10.3.1](https://github.com/margelo/react-native-nitro-sqlite/compare/v10.3.0...v10.3.1) (2026-11-17)


### 💨 Performance Improvements

* begin deferred transactions synchronously ([#501](https://github.com/margelo/react-native-nitro-sqlite/issues/501)) ([dd43898](https://github.com/margelo/react-native-nitro-sqlite/commit/dd438984bf3b53b661d61fd1424b1d06471eb43b))
* drop promise layers around transactions ([#500](https://github.com/margelo/react-native-nitro-sqlite/issues/500)) ([a939f67](https://github.com/margelo/react-native-nitro-sqlite/commit/a939f67de512a4e3e996932505419fbe3bdca436))
* drop promise layers from async queries ([#496](https://github.com/margelo/react-native-nitro-sqlite/issues/496)) ([92a2855](https://github.com/margelo/react-native-nitro-sqlite/commit/92a28557ab54946307202b8bdf4f8475534516d3))
* drop promise layers from batch and file loading ([#499](https://github.com/margelo/react-native-nitro-sqlite/issues/499)) ([77a8667](https://github.com/margelo/react-native-nitro-sqlite/commit/77a8667b304b1a8d8f198ba1fea5e19bcdfa3b30))
* run prepared async executions on the connection worker ([#503](https://github.com/margelo/react-native-nitro-sqlite/issues/503)) ([3da8dc9](https://github.com/margelo/react-native-nitro-sqlite/commit/3da8dc95572e1a0e5bbeb467a35ec124964929f8))
* send row batches to one registered handler ([#504](https://github.com/margelo/react-native-nitro-sqlite/issues/504)) ([ed85f1a](https://github.com/margelo/react-native-nitro-sqlite/commit/ed85f1ab80109a086fe89bcd6dfcc45ceec52d1e))
* start statements directly when the queue is free ([#502](https://github.com/margelo/react-native-nitro-sqlite/issues/502)) ([4339a76](https://github.com/margelo/react-native-nitro-sqlite/commit/4339a76bdc446c5d3b40fe9d19b67bc0decaf7c3))


### 🐛 Bug Fixes

* reject loadFileAsync on a closed connection ([#498](https://github.com/margelo/react-native-nitro-sqlite/issues/498)) ([88e72ac](https://github.com/margelo/react-native-nitro-sqlite/commit/88e72acf8f0af9ff39b2cc8c5d925229126dda09))


### 🏗️ Project configuration and build flow

* **example:** bundle Drizzle fixtures in release builds ([#489](https://github.com/margelo/react-native-nitro-sqlite/issues/489)) ([b9b4cb8](https://github.com/margelo/react-native-nitro-sqlite/commit/b9b4cb80de309457ed09b0c702a574f51aafdcf9))

## [10.3.0](https://github.com/margelo/react-native-nitro-sqlite/compare/v10.2.0...v10.3.0) (2026-11-10)


### ⚠ BREAKING CHANGES

* The package no longer ships a CommonJS build. Jest setups that load react-native-nitro-sqlite/mock must add the package to transformIgnorePatterns so Jest transforms its ES modules.

### 🛠️ Dependency Upgrades

* **deps:** bump callstackincubator/react-native-harness from 1.6.0 to 1.7.0 in the actions group ([#471](https://github.com/margelo/react-native-nitro-sqlite/issues/471)) ([67cd86f](https://github.com/margelo/react-native-nitro-sqlite/commit/67cd86fb58ad9709028e448910a2fc2fb8af5254))
* **deps:** bump Nitro to 0.37.2 ([#473](https://github.com/margelo/react-native-nitro-sqlite/issues/473)) ([790742f](https://github.com/margelo/react-native-nitro-sqlite/commit/790742fac89e14447eb118244487a9c6a4569f15))
* **deps:** bump react-native-builder-bob to 0.44.1 ([#477](https://github.com/margelo/react-native-nitro-sqlite/issues/477)) ([518e79d](https://github.com/margelo/react-native-nitro-sqlite/commit/518e79d71cc0fb75712556a7e4ffe611b0376343))


### ✨ Features

* add Drizzle ORM driver ([#448](https://github.com/margelo/react-native-nitro-sqlite/issues/448)) ([cb15889](https://github.com/margelo/react-native-nitro-sqlite/commit/cb158890c0b1412b9fa7b11f2ef82f8318e52cd2))
* add executeRaw to return rows as arrays ([#447](https://github.com/margelo/react-native-nitro-sqlite/issues/447)) ([076a2ba](https://github.com/margelo/react-native-nitro-sqlite/commit/076a2ba777d791149b4eb374e740f8f9be785154))


### 🏗️ Project configuration and build flow

* **example:** benchmark app workloads and Drizzle ([#470](https://github.com/margelo/react-native-nitro-sqlite/issues/470)) ([c12b9a5](https://github.com/margelo/react-native-nitro-sqlite/commit/c12b9a5f231b0f4a4a6c62ca99716512452843c7))
* **example:** benchmark async reads and fractional REAL values ([#469](https://github.com/margelo/react-native-nitro-sqlite/issues/469)) ([1b09ac4](https://github.com/margelo/react-native-nitro-sqlite/commit/1b09ac4b282fee8e7a36d4ae74cff52aace0bc54))
* **example:** upgrade to React Native 0.88 ([#455](https://github.com/margelo/react-native-nitro-sqlite/issues/455)) ([1311185](https://github.com/margelo/react-native-nitro-sqlite/commit/1311185ed40278e03bab4455234aa38a4a31def5))
* ship ESM-only package output ([#475](https://github.com/margelo/react-native-nitro-sqlite/issues/475)) ([1e74395](https://github.com/margelo/react-native-nitro-sqlite/commit/1e74395f3133bd92d2ba680e59b5f232b9c7b0c0))


### 📚 Documentation

* announce 10.3.0 with the ESM-only breaking change ([#480](https://github.com/margelo/react-native-nitro-sqlite/issues/480)) ([56a4a62](https://github.com/margelo/react-native-nitro-sqlite/commit/56a4a6293700baae3ced975021aa0fcdebd30cb3))
* consolidate shared SQLite configuration ([#444](https://github.com/margelo/react-native-nitro-sqlite/issues/444)) ([aa2ab2f](https://github.com/margelo/react-native-nitro-sqlite/commit/aa2ab2f6eeb3925df595998ae60f7499897833e7))
* separate SQLite concepts from NitroSQLite guides ([#445](https://github.com/margelo/react-native-nitro-sqlite/issues/445)) ([8137684](https://github.com/margelo/react-native-nitro-sqlite/commit/813768484e28ae412095c336479ddfa73036fec3))

## [10.2.0](https://github.com/margelo/react-native-nitro-sqlite/compare/v10.1.0...v10.2.0) (2026-10-12)


### 🛠️ Dependency Upgrades

* **deps:** bump actions/download-artifact from 4 to 8 ([#437](https://github.com/margelo/react-native-nitro-sqlite/issues/437)) ([8f38649](https://github.com/margelo/react-native-nitro-sqlite/commit/8f38649c437160454b40ec91d70e277d38427d0a))
* **deps:** bump actions/upload-artifact from 4 to 7 ([#438](https://github.com/margelo/react-native-nitro-sqlite/issues/438)) ([251e509](https://github.com/margelo/react-native-nitro-sqlite/commit/251e509b4cc8166cbb64a14c8a2e5e763b9693d1))


### ✨ Features

* expose error type constants ([#441](https://github.com/margelo/react-native-nitro-sqlite/issues/441)) ([74c7409](https://github.com/margelo/react-native-nitro-sqlite/commit/74c7409d6c3834cf6b7c7bf6ad065a6f493fc59f))


### 💨 Performance Improvements

* improve query and write performance ([#440](https://github.com/margelo/react-native-nitro-sqlite/issues/440)) ([47e0ea5](https://github.com/margelo/react-native-nitro-sqlite/commit/47e0ea5a25c4e1d9de28204576e3d7e0409e472f))


### 🐛 Bug Fixes

* reject SQL containing more than one statement ([#439](https://github.com/margelo/react-native-nitro-sqlite/issues/439)) ([c6d6aab](https://github.com/margelo/react-native-nitro-sqlite/commit/c6d6aab4ee131716d4f71cc9d53ef60b12dc4e47)), closes [#3](https://github.com/margelo/react-native-nitro-sqlite/issues/3)


### 🏗️ Project configuration and build flow

* **deps-dev:** upgrade Mocha to 12 in the example ([#418](https://github.com/margelo/react-native-nitro-sqlite/issues/418)) ([6c47743](https://github.com/margelo/react-native-nitro-sqlite/commit/6c4774364711048e104428d71eb64bfa40ca374e))
