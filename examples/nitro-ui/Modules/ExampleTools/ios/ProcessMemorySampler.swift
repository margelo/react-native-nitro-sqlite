import Darwin
import Foundation

struct ProcessMemorySnapshot: Sendable {
  let baselineBytes: Double
  let peakBytes: Double
  let intervalMs: Double
}

// All mutable sampling state belongs to queue, including timer callbacks and cleanup.
final class ProcessMemorySampler: @unchecked Sendable {
  private let queue = DispatchQueue(label: "com.margelo.benchmark.memory")
  private var sampling: ActiveSampling?

  func start(completion: @escaping @Sendable (Result<Void, Error>) -> Void) {
    queue.async { [self] in
      guard self.sampling == nil else {
        completion(.failure(SamplingError.alreadySampling))
        return
      }
      let baseline = Self.currentFootprint()
      guard baseline > 0 else {
        completion(.failure(SamplingError.unavailable))
        return
      }
      let timer = DispatchSource.makeTimerSource(queue: self.queue)
      self.sampling = ActiveSampling(timer: timer, baselineBytes: baseline, peakBytes: baseline)
      timer.schedule(deadline: .now(), repeating: .milliseconds(20), leeway: .milliseconds(2))
      timer.setEventHandler { [weak self] in self?.updatePeak() }
      timer.resume()
      completion(.success(()))
    }
  }

  func stop(completion: @escaping @Sendable (Result<ProcessMemorySnapshot, Error>) -> Void) {
    queue.async {
      guard let sampling = self.sampling else {
        completion(.failure(SamplingError.notSampling))
        return
      }
      self.updatePeak()
      sampling.timer.cancel()
      self.sampling = nil
      completion(.success(ProcessMemorySnapshot(
        baselineBytes: Double(sampling.baselineBytes),
        peakBytes: Double(sampling.peakBytes),
        intervalMs: 20
      )))
    }
  }

  deinit {
    sampling?.timer.cancel()
  }

  private func updatePeak() {
    guard let sampling else { return }
    sampling.peakBytes = max(sampling.peakBytes, Self.currentFootprint())
  }

  private static func currentFootprint() -> UInt64 {
    var information = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let result = withUnsafeMutablePointer(to: &information) { pointer in
      pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
      }
    }
    return result == KERN_SUCCESS ? information.phys_footprint : 0
  }

  private final class ActiveSampling {
    let timer: DispatchSourceTimer
    let baselineBytes: UInt64
    var peakBytes: UInt64

    init(timer: DispatchSourceTimer, baselineBytes: UInt64, peakBytes: UInt64) {
      self.timer = timer
      self.baselineBytes = baselineBytes
      self.peakBytes = peakBytes
    }
  }

  private enum SamplingError: Error, LocalizedError {
    case alreadySampling
    case notSampling
    case unavailable

    var errorDescription: String? {
      switch self {
      case .alreadySampling: "Memory sampling is already running"
      case .notSampling: "Memory sampling has not started"
      case .unavailable: "Could not read the process footprint"
      }
    }
  }
}
