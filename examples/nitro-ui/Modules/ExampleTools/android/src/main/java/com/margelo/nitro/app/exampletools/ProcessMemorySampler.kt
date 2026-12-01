package com.margelo.nitro.app.exampletools

import android.os.Debug
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

data class ProcessMemorySnapshot(
  val baselineBytes: Double,
  val peakBytes: Double,
  val intervalMs: Double,
)

class ProcessMemorySampler : AutoCloseable {
  private val scheduler = Executors.newSingleThreadScheduledExecutor { task ->
    Thread(task, "nitro-sqlite-process-memory").apply { isDaemon = true }
  }
  private var sampling: ActiveSampling? = null

  fun start(completion: (Result<Unit>) -> Unit) {
    scheduler.execute {
      completion(runCatching {
        check(sampling == null) { "Memory sampling is already running" }
        val baseline = currentPssBytes()
        val timer = scheduler.scheduleAtFixedRate({ updatePeak() }, 0, 20, TimeUnit.MILLISECONDS)
        sampling = ActiveSampling(baseline, baseline, timer)
      })
    }
  }

  fun stop(completion: (Result<ProcessMemorySnapshot>) -> Unit) {
    scheduler.execute {
      completion(runCatching {
        val active = checkNotNull(sampling) { "Memory sampling has not started" }
        active.timer.cancel(false)
        updatePeak()
        sampling = null
        ProcessMemorySnapshot(active.baselineBytes.toDouble(), active.peakBytes.toDouble(), 20.0)
      })
    }
  }

  override fun close() {
    if (scheduler.isShutdown) return
    try {
      scheduler.execute {
        sampling?.timer?.cancel(false)
        sampling = null
        scheduler.shutdown()
      }
    } catch (error: RejectedExecutionException) {
      if (!scheduler.isShutdown) throw error
    }
  }

  private fun updatePeak() {
    val active = sampling ?: return
    active.peakBytes = maxOf(active.peakBytes, currentPssBytes())
  }

  private fun currentPssBytes(): Long {
    val information = Debug.MemoryInfo()
    Debug.getMemoryInfo(information)
    return information.totalPss.toLong() * 1024
  }

  private class ActiveSampling(
    val baselineBytes: Long,
    var peakBytes: Long,
    val timer: ScheduledFuture<*>,
  )
}
