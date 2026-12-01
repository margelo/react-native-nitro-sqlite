package com.margelo.nitro.rnnitrosqlite

import android.content.Context
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/** Compatibility entry point for standalone hosts configured before the native package rename.
 * Uses the same application context and database directory as the current initializer.
 */
@Deprecated("Use com.margelo.nitro.nitrosqlite.SQLiteModule")
object SQLiteModule : NitroActivityInitializer {
  /** Forwards activity initialization to the current standalone module. */
  override fun onCreate(activity: NitroActivity) {
    com.margelo.nitro.nitrosqlite.SQLiteModule.onCreate(activity)
  }

  /** Forwards custom runtime initialization without retaining the supplied Activity. */
  @JvmStatic
  fun initialize(context: Context) {
    com.margelo.nitro.nitrosqlite.SQLiteModule.initialize(context)
  }
}
