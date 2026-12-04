export type MemoryMeasurement =
  | {
      status: 'measured'
      metric: 'physicalFootprint' | 'totalPss'
      baselineBytes: number
      peakBytes: number
      increaseBytes: number
      peakWalBytes?: number
      intervalMs: number
    }
  | { status: 'unavailable'; reason: string }
