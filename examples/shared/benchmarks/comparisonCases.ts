import { mixedCase } from './mixedCase'
import { readCases } from './readCases'
import { writeCases } from './writeCases'

const caseIds = [
  'write-execute',
  'write-prepared',
  'write-batch',
  'write-asyncSequential',
  'write-asyncQueued',
  'write-transaction',
  'write-batchAsync',
  'read-point-execute',
  'read-point-prepared',
  'read-narrow',
  'read-wide',
  'mixed-wal',
]

export const comparisonCases = caseIds.map((id) => {
  const benchmark = [...writeCases, ...readCases, mixedCase].find(
    (candidate) => candidate.id === id,
  )
  if (!benchmark) throw new Error(`Missing benchmark case ${id}`)
  return benchmark
})
