import { Linking, Platform, Settings } from 'react-native'

import { type BenchmarkLaunch } from '../../../shared/benchmarks/launch'
export {
  createBenchmarkSeed,
  type BenchmarkLaunch,
} from '../../../shared/benchmarks/launch'

export async function readBenchmarkLaunch(): Promise<BenchmarkLaunch | null> {
  if (Platform.OS === 'ios') {
    const enabled: unknown = Settings.get('benchmarkAutorun')
    if (enabled !== '1' && enabled !== 1 && enabled !== true) return null
    return parseLaunch(
      Settings.get('benchmarkLabel'),
      Settings.get('benchmarkSeed'),
    )
  }

  if (Platform.OS !== 'android') return null

  try {
    // Only the link that started the app counts. See CONTRIBUTING.md for the cold-start command.
    const url = await Linking.getInitialURL()
    const match = url?.match(/^nitrosqlitebench:\/\/run\?([^#]+)$/)
    if (!match) return null
    const params = new URLSearchParams(match[1])
    return parseLaunch(params.get('label'), params.get('seed'))
  } catch (error) {
    console.warn('Could not read benchmark launch link', error)
    return null
  }
}

function parseLaunch(label: unknown, seed: unknown): BenchmarkLaunch | null {
  const parsedSeed =
    typeof seed === 'string' && /^\d+$/.test(seed) ? Number(seed) : seed
  if (
    typeof label !== 'string' ||
    !label.trim() ||
    typeof parsedSeed !== 'number' ||
    !Number.isInteger(parsedSeed) ||
    parsedSeed < 0 ||
    parsedSeed > 0xffffffff
  ) {
    console.warn(
      'Benchmark autorun requires a label and an unsigned 32-bit seed',
    )
    return null
  }
  return { buildLabel: label.trim(), seed: parsedSeed }
}
