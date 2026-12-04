package com.margelo.rnnitrosqlite.example

import android.os.Build
import android.os.Debug
import android.os.Process
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

class BenchmarkMemoryModule(context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  private val scheduler = Executors.newSingleThreadScheduledExecutor()
  private var sampling: ScheduledFuture<*>? = null
  private var baselineBytes = 0L
  private var peakBytes = 0L
  private var walFile: File? = null
  private var peakWalBytes = 0L

  override fun getName() = "BenchmarkMemory"

  @ReactMethod
  @Synchronized
  fun startSampling(walPath: String?, promise: Promise) {
    if (sampling != null) {
      promise.reject("already_sampling", "Memory sampling is already running")
      return
    }

    baselineBytes = currentPssBytes()
    peakBytes = baselineBytes
    walFile = walPath?.let(::File)
    peakWalBytes = 0
    sampling = scheduler.scheduleAtFixedRate(
      { updatePeak() },
      0,
      20,
      TimeUnit.MILLISECONDS,
    )
    promise.resolve(null)
  }

  @ReactMethod
  @Synchronized
  fun stopSampling(promise: Promise) {
    val current = sampling
    if (current == null) {
      promise.reject("not_sampling", "Memory sampling has not started")
      return
    }

    current.cancel(false)
    sampling = null
    updatePeak()
    promise.resolve(Arguments.createMap().apply {
      putString("metric", "totalPss")
      putDouble("baselineBytes", baselineBytes.toDouble())
      putDouble("peakBytes", peakBytes.toDouble())
      putInt("intervalMs", 20)
      if (walFile != null) putDouble("peakWalBytes", peakWalBytes.toDouble())
    })
    walFile = null
  }

  @ReactMethod
  fun getProcessCpuMs(promise: Promise) {
    promise.resolve(Process.getElapsedCpuTime().toDouble())
  }

  @ReactMethod
  fun getDeviceIdentifier(promise: Promise) {
    promise.resolve(Build.MODEL)
  }

  @Synchronized
  override fun invalidate() {
    sampling?.cancel(false)
    sampling = null
    walFile = null
    scheduler.shutdownNow()
    super.invalidate()
  }

  @Synchronized
  private fun updatePeak() {
    peakBytes = maxOf(peakBytes, currentPssBytes())
    walFile?.let { peakWalBytes = maxOf(peakWalBytes, it.length()) }
  }

  private fun currentPssBytes(): Long {
    val info = Debug.MemoryInfo()
    Debug.getMemoryInfo(info)
    return info.totalPss.toLong() * 1024
  }
}
