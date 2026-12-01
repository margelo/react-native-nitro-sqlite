import Darwin
import Foundation
internal import NitroModules
import UIKit

final class HybridExampleTools: HybridExampleToolsSpec {
  private let memory = ProcessMemorySampler()
  private let keyboard = KeyboardInsetObserver()

  func observeKeyboardInset(listener: any Callback<Double, Void>) throws {
    DispatchQueue.main.async { [keyboard] in
      keyboard.start { inset in
        listener.callAndForget(inset)
      }
    }
  }

  func stopObservingKeyboardInset() throws {
    DispatchQueue.main.async { [keyboard] in keyboard.stop() }
  }

  var osVersion: String { ProcessInfo.processInfo.operatingSystemVersionString }
  var deviceModel: String {
    if let simulator = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
      return simulator
    }
    var system = utsname()
    uname(&system)
    let capacity = MemoryLayout.size(ofValue: system.machine)
    return withUnsafePointer(to: &system.machine) { pointer in
      pointer.withMemoryRebound(to: CChar.self, capacity: capacity) { String(cString: $0) }
    }
  }

  func copyText(text: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    DispatchQueue.main.async {
      UIPasteboard.general.string = text
      promise.resolve()
    }
    return promise
  }

  func shareText(text: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    DispatchQueue.main.async {
      guard
        let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first,
        let window = scene.windows.first(where: \.isKeyWindow),
        var presenter = window.rootViewController
      else {
        promise.reject(
          error: NSError(
            domain: "ExampleTools", code: 1,
            userInfo: [NSLocalizedDescriptionKey: "No active screen can present the share sheet"]))
        return
      }
      while let presented = presenter.presentedViewController { presenter = presented }
      let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
      if let popover = sheet.popoverPresentationController {
        popover.sourceView = presenter.view
        popover.sourceRect = CGRect(
          x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
      }
      presenter.present(sheet, animated: true) { promise.resolve() }
    }
    return promise
  }

  func getBundledSQLPath() throws -> String? {
    Bundle.main.url(forResource: "load-file-with-error", withExtension: "sql")?.path
  }

  func startMemorySampling() throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    memory.start { result in
      switch result {
      case .success: promise.resolve()
      case .failure(let error): promise.reject(error: error)
      }
    }
    return promise
  }

  func stopMemorySampling() throws -> any Promise<ProcessMemorySample> {
    let promise = Promise___ExampleTools__ProcessMemorySample.pending()
    memory.stop { result in
      switch result {
      case .success(let sample):
        promise.resolve(
          result: ProcessMemorySample(
            metric: .physicalfootprint, baselineBytes: sample.baselineBytes,
            peakBytes: sample.peakBytes, intervalMs: sample.intervalMs))
      case .failure(let error): promise.reject(error: error)
      }
    }
    return promise
  }
}
