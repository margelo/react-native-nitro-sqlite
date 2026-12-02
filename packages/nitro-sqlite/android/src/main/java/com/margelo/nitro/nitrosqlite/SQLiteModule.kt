package com.margelo.nitro.nitrosqlite

import android.content.Context
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/** Initializes SQLite's directory provider before the standalone runtime evaluates JavaScript. */
object SQLiteModule : NitroActivityInitializer {
  @Volatile private var applicationContext: Context? = null

  /** Called by NitroActivity for each Activity instance. Retains only its application context. */
  override fun onCreate(activity: NitroActivity) {
    initialize(activity)
  }

  /** Custom runtime hosts must call this before importing nitro-sqlite in JavaScript.
   * Repeated calls are safe. The context is reduced to its application context to avoid retaining an Activity.
   */
  @JvmStatic
  fun initialize(context: Context) {
    applicationContext = context.applicationContext
  }

  internal fun requireContext(): Context = applicationContext
    ?: throw IllegalStateException("SQLiteModule.initialize(applicationContext) must run before importing nitro-sqlite")
}
