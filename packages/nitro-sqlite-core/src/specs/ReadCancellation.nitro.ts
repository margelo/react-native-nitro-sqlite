import type { HybridObject } from 'nitro-core'

/** Single-use cancellation token created by `NitroSQLite.native.createReadCancellation()`. */
export interface ReadCancellation
  extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
  /** Cancel the associated read. Calling this again or after native completion has no effect. */
  cancel(): void
}
