import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/ReadCancellation'

/** Single-use cancellation token created by `NitroSQLite.native.createReadCancellation()`. */
@iOS({
  language: 'c++',
  implementation: {
    className: 'HybridReadCancellation',
    include: '"hybridObjects/HybridReadCancellation.hpp"',
  },
})
@Android({
  language: 'c++',
  implementation: {
    className: 'HybridReadCancellation',
    include: '"hybridObjects/HybridReadCancellation.hpp"',
  },
})
export declare class ReadCancellation extends HybridObject {
  /** Cancel the associated read. Calling this again or after native completion has no effect. */
  cancel(): void
}
