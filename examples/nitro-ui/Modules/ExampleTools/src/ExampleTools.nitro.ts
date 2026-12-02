import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/ExampleTools'

/** Process memory metric supported by the platform sampler. */
export type ProcessMemoryMetric = 'physicalFootprint' | 'totalPss'

/** Native sample range, in bytes, collected while a benchmark runs. */
export interface ProcessMemorySample {
  metric: ProcessMemoryMetric
  baselineBytes: number
  peakBytes: number
  intervalMs: number
}

/** App-only native services for examples. */
@iOS({ language: 'swift', implementation: { className: 'HybridExampleTools' } })
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridExampleTools' },
})
export declare class ExampleTools extends HybridObject {
  constructor()
  /**
   * Observe the docked keyboard overlap beyond the active window's bottom safe area,
   * in points. Captures this app's foreground key-window scene on first attachment.
   * Replaces this instance's listener. Android reports zero because its window resizes.
   */
  observeKeyboardInset(listener: (inset: number) => void): void
  /** Remove this instance's keyboard observer. Safe to call repeatedly. */
  stopObservingKeyboardInset(): void
  /** Operating system version used in benchmark reports. */
  readonly osVersion: string
  /** Device hardware identifier used in benchmark reports. */
  readonly deviceModel: string
  /** Copy plain text to the system clipboard. */
  copyText(text: string): Promise<void>
  /** Open the platform share sheet. Completion does not wait for its dismissal. */
  shareText(text: string): Promise<void>
  /** Return a readable native path for the bundled loadFile test fixture. */
  getBundledSQLPath(): string | undefined
  /** Start the platform process-memory sampler. Rejects if a sample is already active. */
  startMemorySampling(): Promise<void>
  /** Stop sampling and return the observed baseline and peak. Rejects if no sample is active. */
  stopMemorySampling(): Promise<ProcessMemorySample>
}
