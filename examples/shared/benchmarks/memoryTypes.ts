export type MemoryMeasurement =
  | {
      status: 'measured'
      metric: 'physicalFootprint' | 'totalPss'
      baselineBytes: number
      peakBytes: number
      increaseBytes: number
      intervalMs: number
    }
  | { status: 'unavailable'; reason: string }
