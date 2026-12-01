package com.margelo.nitro.nitrosqlite

import androidx.annotation.Keep

/** Provides app-private storage paths to the shared database implementation. */
@Keep
class HybridPlatformContext : HybridPlatformContextSpec() {
  companion object : HybridPlatformContextSpec.Companion {
    override val databaseDirectory: String
      get() = SQLiteModule.requireContext().filesDir.absolutePath

    override val temporaryDirectory: String?
      get() = SQLiteModule.requireContext().cacheDir.absolutePath

    override val legacyDatabaseDirectory: String?
      get() = null
  }
}
