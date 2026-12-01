#pragma once

namespace margelo::nitrosqlitevec {

/** Register the statically linked sqlite-vec initializer as a SQLite auto-extension.
 * A process-wide once flag makes repeated calls safe before each database open.
 */
void registerVectorExtensions();

} // namespace margelo::nitrosqlitevec

namespace margelo::rnnitrosqlitevec {

/** Compatibility entry point that forwards to margelo::nitrosqlitevec::registerVectorExtensions(). */
void registerVectorExtensions();

} // namespace margelo::rnnitrosqlitevec
