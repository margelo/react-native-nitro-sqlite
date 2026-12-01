import UIKit

/// Observes docked keyboard frames for one app window, without per-frame polling.
final class KeyboardInsetObserver: NSObject {
  // Pages can subscribe after autofocus. The home page records earlier scene events.
  private static var framesByScene: [String: CGRect] = [:]
  private weak var window: UIWindow?
  private var listener: ((Double) -> Void)?
  private var lastInset: Double?

  func start(listener: @escaping (Double) -> Void) {
    stop()
    self.listener = listener
    let notifications = NotificationCenter.default
    notifications.addObserver(
      self, selector: #selector(attach), name: UIWindow.didBecomeKeyNotification, object: nil)
    for name in [UIResponder.keyboardWillChangeFrameNotification,
                 UIResponder.keyboardDidChangeFrameNotification,
                 UIResponder.keyboardWillHideNotification,
                 UIResponder.keyboardDidHideNotification] {
      notifications.addObserver(self, selector: #selector(keyboardChanged(_:)), name: name, object: nil)
    }
    attach()
  }

  func stop() {
    NotificationCenter.default.removeObserver(self)
    listener = nil
    lastInset = nil
    window = nil
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  @objc private func attach() {
    guard window == nil else { return }
    guard let window = UIApplication.shared.connectedScenes
      .compactMap({ $0 as? UIWindowScene })
      .filter({ $0.activationState == .foregroundActive })
      .flatMap(\.windows)
      .first(where: \.isKeyWindow),
      let scene = window.windowScene
    else { return }
    self.window = window
    if let frame = Self.framesByScene[scene.session.persistentIdentifier] {
      emit(screenFrame: frame)
      return
    }
    // UIWindow's guide does not follow the keyboard in this host. Seed from its
    // visible controller instead, including focus that preceded this subscription.
    var controller = window.rootViewController
    while let current = controller {
      if let presented = current.presentedViewController { controller = presented }
      else if let navigation = current as? UINavigationController { controller = navigation.visibleViewController }
      else if let tab = current as? UITabBarController { controller = tab.selectedViewController }
      else if let child = current.children.last { controller = child }
      else { break }
    }
    guard let root = controller?.view else { emit(inset: 0); return }
    root.layoutIfNeeded()
    let guide = root.keyboardLayoutGuide.layoutFrame
    let frame = root.convert(guide, to: window)
    let overlap = guide.width > 0 ? window.bounds.maxY - window.safeAreaInsets.bottom - frame.minY : 0
    emit(inset: max(0, overlap))
  }

  @objc private func keyboardChanged(_ notification: Notification) {
    attach()
    guard let window, let scene = window.windowScene,
          scene.activationState == .foregroundActive,
          window.isKeyWindow else { return }
    // Keyboard notifications are process-wide; bind them only to the scene owning focus.
    let hasFocus = containsFirstResponder(window)
    guard hasFocus || (lastInset ?? 0) > 0 else { return }
    let isHidden = notification.name == UIResponder.keyboardWillHideNotification
      || notification.name == UIResponder.keyboardDidHideNotification
    if isHidden {
      Self.framesByScene.removeValue(forKey: scene.session.persistentIdentifier)
      emit(inset: 0)
      return
    }
    guard let value = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue else { return }
    let frame = value.cgRectValue
    Self.framesByScene[scene.session.persistentIdentifier] = frame
    emit(screenFrame: frame)
  }

  private func emit(screenFrame: CGRect) {
    guard let window else { return }
    let frame = window.convert(screenFrame, from: window.screen.coordinateSpace)
    let intersection = window.bounds.intersection(frame)
    let isDocked = !intersection.isNull && frame.maxY >= window.bounds.maxY - 1
    let inset = isDocked ? max(0, window.bounds.maxY - window.safeAreaInsets.bottom - frame.minY) : 0
    emit(inset: inset)
  }

  private func emit(inset: Double) {
    guard inset != lastInset else { return }
    lastInset = inset
    listener?(inset)
  }

  private func containsFirstResponder(_ view: UIView) -> Bool {
    view.isFirstResponder || view.subviews.contains(where: containsFirstResponder)
  }
}
