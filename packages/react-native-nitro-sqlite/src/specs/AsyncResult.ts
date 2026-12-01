import type { CustomType } from 'react-native-nitro-modules'
import type { BatchQueryResult, FileLoadResult } from '../types'
import type {
  NativeQueryResult,
  NativeRawQueryResult,
} from './NativeQueryResult'

type AsyncResult<Result, Name extends string> = CustomType<
  Promise<Result>,
  `margelo::nitro::rnnitrosqlite::${Name}`,
  { include: 'SQLiteAsyncResult.hpp' }
>

/** Promise of a native query result, settled on the JavaScript thread. */
export type AsyncQueryResult = AsyncResult<
  NativeQueryResult,
  'AsyncQueryResult'
>
/** Promise of a native raw query result, settled on the JavaScript thread. */
export type AsyncRawQueryResult = AsyncResult<
  NativeRawQueryResult,
  'AsyncRawQueryResult'
>
/** Promise of a native batch result, settled on the JavaScript thread. */
export type AsyncBatchQueryResult = AsyncResult<
  BatchQueryResult,
  'AsyncBatchQueryResult'
>
/** Promise of a native file import result, settled on the JavaScript thread. */
export type AsyncFileLoadResult = AsyncResult<
  FileLoadResult,
  'AsyncFileLoadResult'
>
