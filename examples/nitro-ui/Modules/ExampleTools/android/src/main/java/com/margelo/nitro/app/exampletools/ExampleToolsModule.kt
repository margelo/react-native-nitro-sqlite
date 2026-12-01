package com.margelo.nitro.app.exampletools

import android.content.Context
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer
import java.lang.ref.WeakReference

/** Application services and the current presentation activity for this example only. */
object ExampleToolsModule : NitroActivityInitializer {
  @Volatile private var context: Context? = null
  @Volatile private var activity = WeakReference<NitroActivity>(null)

  override fun onCreate(activity: NitroActivity) {
    context = activity.applicationContext
    this.activity = WeakReference(activity)
  }

  fun requireContext(): Context = context ?: error("ExampleTools needs an initialized application context")
  fun requireActivity(): NitroActivity = activity.get() ?: error("ExampleTools needs an active screen")
}
