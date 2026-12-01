/** Keep replay and cleanup failures visible in exported benchmark reports. */
export function describeBenchmarkError(error: unknown): string {
  if (error instanceof AggregateError) {
    return (
      error.message + ': ' + error.errors.map(describeBenchmarkError).join('; ')
    )
  }
  return error instanceof Error ? error.message : String(error)
}
