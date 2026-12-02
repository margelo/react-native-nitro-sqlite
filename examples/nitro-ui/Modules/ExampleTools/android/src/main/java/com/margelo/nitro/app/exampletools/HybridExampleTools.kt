package com.margelo.nitro.app.exampletools

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.os.Build
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import java.io.File

/** App-only platform operations used by the SQLite example screens. */
class HybridExampleTools : HybridExampleToolsSpec() {
  private val memory = ProcessMemorySampler()

  override fun observeKeyboardInset(listener: Callback<(Double) -> Unit>) {
    listener.callAndForget(0.0)
  }
  override fun stopObservingKeyboardInset() {}

  override val osVersion: String get() = Build.VERSION.RELEASE
  override val deviceModel: String get() = Build.MODEL

  override fun copyText(text: String): Promise<Unit> {
    val promise = Promise<Unit>()
    val clipboard = ExampleToolsModule.requireContext().getSystemService(ClipboardManager::class.java)
      ?: error("The system clipboard is unavailable")
    ExampleToolsModule.requireActivity().runOnUiThread {
      try {
        clipboard.setPrimaryClip(ClipData.newPlainText("Nitro SQLite", text))
        promise.resolve(Unit)
      } catch (error: Exception) {
        promise.reject(error)
      }
    }
    return promise
  }

  override fun shareText(text: String): Promise<Unit> {
    val promise = Promise<Unit>()
    val activity = ExampleToolsModule.requireActivity()
    activity.runOnUiThread {
      try {
        val content = Intent(Intent.ACTION_SEND).apply {
          type = "text/plain"
          putExtra(Intent.EXTRA_TEXT, text)
        }
        activity.startActivity(Intent.createChooser(content, "Share benchmark report"))
        promise.resolve(Unit)
      } catch (error: Exception) {
        promise.reject(error)
      }
    }
    return promise
  }

  override fun getBundledSQLPath(): String {
    val context = ExampleToolsModule.requireContext()
    val file = File(context.cacheDir, "load-file-with-error.sql")
    context.assets.open("load-file-with-error.sql").use { source ->
      file.outputStream().use { source.copyTo(it) }
    }
    return file.absolutePath
  }

  override fun startMemorySampling(): Promise<Unit> {
    val promise = Promise<Unit>()
    memory.start { result ->
      result.fold({ promise.resolve(Unit) }, { promise.reject(it) })
    }
    return promise
  }

  override fun stopMemorySampling(): Promise<ProcessMemorySample> {
    val promise = Promise<ProcessMemorySample>()
    memory.stop { result ->
      result.fold({ sample ->
        promise.resolve(ProcessMemorySample(
          ProcessMemoryMetric.TOTALPSS,
          sample.baselineBytes,
          sample.peakBytes,
          sample.intervalMs,
        ))
      }, { promise.reject(it) })
    }
    return promise
  }

  override fun dispose() {
    memory.close()
    super.dispose()
  }

  protected fun finalize() {
    memory.close()
  }

  companion object : HybridExampleToolsSpec.Companion {
    override fun constructor() = HybridExampleTools()
  }
}
