import { SQLiteVec } from './SQLiteVec.nitro'

export * from './helpers'

/**
 * Enable sqlite-vec functions and vec0 on connections opened after this call.
 * Call before opening databases. Registration lasts for the process lifetime;
 * repeated calls are safe. Existing connections are unchanged.
 * @throws If native extension registration fails.
 */
export function registerVectorExtensions(): void {
  new SQLiteVec().enable()
}
